import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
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
