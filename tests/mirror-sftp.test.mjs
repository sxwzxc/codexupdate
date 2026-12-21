import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import test from "node:test";
import SftpClient from "ssh2-sftp-client";
import { MirrorSftp, sftpOptions } from "../scripts/mirror-sftp.mjs";

const key = Buffer.from("test host key");
const env = {
  SFTP_HOST: "example.com",
  SFTP_USER: "publisher",
  SFTP_PRIVATE_KEY: "test private key",
  SFTP_HOST_FINGERPRINT: `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=$/, "")}`,
  SFTP_REMOTE_DIR: "/index",
};

test("SFTP config pins the host key and rejects missing or malformed settings", () => {
  const { root, connection } = sftpOptions(env);
  assert.equal(root, "/index");
  assert.equal(connection.port, 22);
  assert.equal(connection.hostVerifier(key), true);
  assert.equal(connection.hostVerifier(Buffer.from("wrong key")), false);
  assert.throws(() => sftpOptions({ ...env, SFTP_HOST_FINGERPRINT: "" }), /fingerprint/);
  assert.throws(() => sftpOptions({ ...env, SFTP_PRIVATE_KEY: "" }), /private key/);
  assert.throws(() => sftpOptions({ ...env, SFTP_PORT: "65536" }), /port/);
  assert.throws(() => sftpOptions({ ...env, SFTP_REMOTE_DIR: "/a/../index" }), /directory/);
});

test("SFTP rejects absolute and parent paths before issuing any operation", async () => {
  const remote = new MirrorSftp(sftpOptions(env));
  await assert.rejects(remote.remove("/data/latest.json"), /Unsafe relative/);
  await assert.rejects(remote.readJson("data/../../other.json"), /Unsafe relative/);
});

test("SFTP does not finish reading metadata before the remote handle closes", async (t) => {
  let handleClosed = false;
  const stream = new Readable({
    autoDestroy: false,
    emitClose: false,
    read() {
      this.push(Buffer.from('{"release": true}'));
      this.push(null);
    },
  });
  stream.once("end", () => setImmediate(() => {
    handleClosed = true;
    stream.emit("close");
  }));
  t.mock.method(SftpClient.prototype, "createReadStream", () => stream);
  const remote = new MirrorSftp(sftpOptions(env));
  assert.deepEqual(await remote.readJson("data/latest.json"), { release: true });
  assert.equal(handleClosed, true, "the connection is now safe to close");
});

test("SFTP metadata handles missing files and surfaces close errors", async (t) => {
  const open = t.mock.method(SftpClient.prototype, "createReadStream", () => {
    const stream = new Readable({ read() {} });
    setImmediate(() => stream.emit("error", Object.assign(new Error("No such file"), { code: 2 })));
    return stream;
  });
  const remote = new MirrorSftp(sftpOptions(env));
  assert.equal(await remote.readJson("data/missing.json"), null);

  open.mock.mockImplementation(() => {
    const stream = Readable.from([Buffer.from("{}")], { autoDestroy: false });
    stream.once("end", () => setImmediate(() => stream.emit("error", new Error("Close failed"))));
    // Match the SSH2 stream: do not emit close automatically at EOF.
    return stream;
  });
  await assert.rejects(remote.readJson("data/latest.json"), /Close failed/);
});

test("SFTP cleanup recognizes regular files without treating links as files", async (t) => {
  t.mock.method(SftpClient.prototype, "list", async (_path, filter) => {
    const entries = [
      { name: ".", type: "d" }, { name: "..", type: "d" },
      { name: "release", type: "d" }, { name: "checksums.txt", type: "-" },
      { name: "link", type: "l" },
    ];
    return filter ? entries.filter(filter) : entries;
  });
  const remote = new MirrorSftp(sftpOptions(env));
  assert.deepEqual(await remote.list("releases"), [
    { name: "release", isDirectory: true, isFile: false },
    { name: "checksums.txt", isDirectory: false, isFile: true },
    { name: "link", isDirectory: false, isFile: false },
  ]);
});
