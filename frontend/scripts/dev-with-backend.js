/* eslint-disable @typescript-eslint/no-require-imports */
const net = require("net");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const frontendDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(frontendDir, "..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const useShell = process.platform === "win32";

function readRootEnvValue(name) {
  const envPath = path.join(repoRoot, ".env");
  if (!fs.existsSync(envPath)) {
    return null;
  }

  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  const prefix = `${name}=`;
  const match = lines.find((line) => line.trim().startsWith(prefix));
  return match ? match.trim().slice(prefix.length).replace(/^["']|["']$/g, "") : null;
}

const backendPort = Number(process.env.PORT ?? readRootEnvValue("PORT") ?? 4000);

function isPortOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = new net.Socket();

    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      resolve(false);
    });

    socket.connect(port, host);
  });
}

function prefixPipe(stream, prefix, target) {
  stream.on("data", (chunk) => {
    target.write(`${prefix}${chunk}`);
  });
}

function spawnNpm(args, cwd) {
  return spawn(npmCommand, args, {
    cwd,
    stdio: ["inherit", "pipe", "pipe"],
    env: process.env,
    shell: useShell,
  });
}

async function main() {
  let backendProcess = null;
  const backendRunning = await isPortOpen(backendPort);

  if (!backendRunning) {
    backendProcess = spawnNpm(["run", "dev", "--workspace", "backend"], repoRoot);

    prefixPipe(backendProcess.stdout, "[backend] ", process.stdout);
    prefixPipe(backendProcess.stderr, "[backend] ", process.stderr);
  }

  const nextProcess = spawnNpm(["run", "next:dev"], frontendDir);

  prefixPipe(nextProcess.stdout, "[frontend] ", process.stdout);
  prefixPipe(nextProcess.stderr, "[frontend] ", process.stderr);

  function shutdown() {
    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill();
    }

    if (!nextProcess.killed) {
      nextProcess.kill();
    }
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  nextProcess.on("exit", (code) => {
    shutdown();
    process.exit(code ?? 0);
  });

  if (backendProcess) {
    backendProcess.on("exit", (code) => {
      if (code && code !== 0) {
        process.stderr.write(`\n[backend] exited with code ${code}\n`);
      }
    });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
