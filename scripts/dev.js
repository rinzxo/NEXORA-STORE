const { spawn } = require("child_process");
const net = require("net");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const backendPort = 4000;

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

function startWorkspace(name, color) {
  const child = spawn(npmCommand, ["run", "dev", "--workspace", name], {
    cwd: rootDir,
    stdio: ["inherit", "pipe", "pipe"],
    env: process.env,
  });

  child.stdout.on("data", (chunk) => {
    process.stdout.write(`\x1b[${color}m[${name}]\x1b[0m ${chunk}`);
  });

  child.stderr.on("data", (chunk) => {
    process.stderr.write(`\x1b[${color}m[${name}]\x1b[0m ${chunk}`);
  });

  child.on("exit", (code, signal) => {
    const reason = signal ? `signal ${signal}` : `code ${code ?? 0}`;
    process.stderr.write(`\n[${name}] exited with ${reason}\n`);
    shutdown();
  });

  return child;
}

let shuttingDown = false;
const children = [];

function shutdown() {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

async function main() {
  const backendRunning = await isPortOpen(backendPort);

  if (backendRunning) {
    process.stdout.write(`[backend] Reusing existing server on http://localhost:${backendPort}\n`);
  } else {
    children.push(startWorkspace("backend", "36"));
  }

  children.push(startWorkspace("frontend", "35"));
}

main().catch((error) => {
  process.stderr.write(`Failed to start dev workspaces: ${error instanceof Error ? error.message : String(error)}\n`);
  shutdown();
  process.exit(1);
});
