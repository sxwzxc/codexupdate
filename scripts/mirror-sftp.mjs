import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import SftpClient from "ssh2-sftp-client";

export function sftpOptions(env) {
  const host = env.SFTP_HOST;
  const username = env.SFTP_USER;
  if (!host || !username || !(env.SFTP_PRIVATE_KEY || env.SFTP_PRIVATE_KEY_FILE))
    throw new Error("Missing SFTP host, user, or private key");
  const port = Number(env.SFTP_PORT || 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid SFTP port");
  const fingerprint = /^SHA256:([A-Za-z0-9+/]{43})=?$/.exec(env.SFTP_HOST_FINGERPRINT || "");
  if (!fingerprint) throw new Error("Set SFTP_HOST_FINGERPRINT to the SSH host key SHA256 fingerprint");
  const expected = Buffer.from(fingerprint[1], "base64");
  const root = env.SFTP_REMOTE_DIR || "/";
  if (!root.startsWith("/") || root.split("/").includes("..") || /[\r\n\0\\]/.test(root))
    throw new Error("Unsafe SFTP directory");
  return {
    root: posix.normalize(root),
    connection: {
      host,
      port,
      username,
      privateKey: env.SFTP_PRIVATE_KEY || readFileSync(env.SFTP_PRIVATE_KEY_FILE),
      algorithms: { serverHostKey: ["ssh-ed25519"] },
      hostVerifier: (key) => timingSafeEqual(expected, createHash("sha256").update(key).digest()),
      readyTimeout: 20000,
      keepaliveInterval: 15000,
      keepaliveCountMax: 4,
    },
  };
}

export class MirrorSftp {
  #client = new SftpClient();
  #options;

  constructor(options) {
    this.#options = options;
  }

  #path(relative) {
    if (!relative || relative.startsWith("/") || relative.split("/").includes("..") || /[\r\n\0\\]/.test(relative))
      throw new Error("Unsafe relative SFTP path");
    return posix.join(this.#options.root, relative);
  }

  async connect() {
    await this.#client.connect(this.#options.connection);
    const root = await this.#client.stat(this.#options.root);
    if (!root.isDirectory) throw new Error("SFTP mirror root is not a directory");
  }

  async close() {
    await this.#client.end();
  }

  async put(relative, data) {
    await this.#client.put(Buffer.isBuffer(data) ? data : Buffer.from(data), this.#path(relative), {
      writeStreamOptions: { mode: 0o664 },
    });
  }

  async upload(file, relative, step) {
    await this.#client.fastPut(file, this.#path(relative), { mode: 0o664, step });
  }

  async readJson(relative) {
    const chunks = [];
    let size = 0;
    try {
      for await (const bytes of this.#client.createReadStream(this.#path(relative))) {
        size += bytes.length;
        if (size > 1024 * 1024) throw new Error("Oversized remote metadata");
        chunks.push(bytes);
      }
    } catch (error) {
      if (error.code === 2) return null;
      throw error;
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }

  async rename(from, to) {
    // Replacing a catalog cannot leave a window where it is missing.
    await this.#client.posixRename(this.#path(from), this.#path(to));
  }

  async ensureDir(directory) {
    await this.#client.mkdir(this.#path(directory), true);
  }

  async size(relative) {
    return (await this.#client.stat(this.#path(relative))).size;
  }

  async list(directory) {
    return (await this.#client.list(this.#path(directory))).map(({ name, type }) => ({
      name,
      isDirectory: type === "d",
    }));
  }

  async remove(relative, ignoreMissing = false) {
    await this.#client.delete(this.#path(relative), ignoreMissing);
  }

  async removeEmptyDir(directory) {
    await this.#client.rmdir(this.#path(directory));
  }
}
