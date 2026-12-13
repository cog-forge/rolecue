#!/usr/bin/env node
/**
 * Unified native dev runner for RoleCue (Auth + Go API via Air + Next.js Frontend).
 * Streams prefixed colored logs in a single terminal and cleanly terminates all
 * process trees on Ctrl+C (SIGINT / SIGTERM).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..", "..");

const RESET = "\x1b[0m";
const COLORS = {
  sys: "\x1b[32m",
  auth: "\x1b[36m",
  api: "\x1b[33m",
  web: "\x1b[35m",
  err: "\x1b[31m",
};

function parseEnvFile(filePath) {
  const out = {};
  if (!existsSync(filePath)) return out;
  const content = readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function logLine(tag, text, isErr = false) {
  const color = COLORS[tag] ?? "";
  const prefix = `${color}[${tag.padEnd(4)}]${RESET}`;
  const writer = isErr ? process.stderr : process.stdout;
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    writer.write(`${prefix} ${line}\n`);
  }
}

function resolveBin(name, fallbacks) {
  for (const candidate of fallbacks) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return name;
}

const isWin = process.platform === "win32";
const home = homedir();
const bunBin = resolveBin(isWin ? "bun.exe" : "bun", [
  path.join(home, ".bun", "bin", isWin ? "bun.exe" : "bun"),
]);
const airBin = resolveBin(isWin ? "air.exe" : "air", [
  path.join(home, "go", "bin", isWin ? "air.exe" : "air"),
  isWin ? path.join(home, "go", "bin", "windows_amd64", "air.exe") : "",
]);
function findPopplerBinDirs() {
  if (!isWin) return [];
  const dirs = [];
  const localAppData =
    process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const wingetPkgs = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  if (existsSync(wingetPkgs)) {
    try {
      for (const pkg of readdirSync(wingetPkgs)) {
        if (!pkg.toLowerCase().includes("poppler")) continue;
        const pkgDir = path.join(wingetPkgs, pkg);
        for (const sub of readdirSync(pkgDir)) {
          const libBin = path.join(pkgDir, sub, "Library", "bin");
          if (existsSync(path.join(libBin, "pdftotext.exe"))) {
            dirs.push(libBin);
          }
        }
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  const linksDir = path.join(localAppData, "Microsoft", "WinGet", "Links");
  if (existsSync(linksDir)) dirs.push(linksDir);
  const gitBin = "C:\\Program Files\\Git\\ucrt64\\bin";
  if (existsSync(path.join(gitBin, "pdftotext.exe"))) dirs.push(gitBin);
  return dirs;
}

const extraPathDirs = findPopplerBinDirs();
const pathKey =
  Object.keys(process.env).find((k) => k.toLowerCase() === "path") || "PATH";
const effectivePath = [...extraPathDirs, process.env[pathKey] || ""].join(
  path.delimiter,
);

const rootEnv = parseEnvFile(path.join(rootDir, ".env"));
const authFileEnv = parseEnvFile(path.join(rootDir, "auth", ".env"));
const dbHost = "127.0.0.1";
const dbPort = rootEnv.DB_PORT || "5432";
const dbUser = rootEnv.DB_USERNAME || "postgres";
const dbPass = rootEnv.DB_PASSWORD || "postgres";
const dbName = rootEnv.DB_DATABASE || "rolecue";
const localDbUrl = `postgres://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPass)}@${dbHost}:${dbPort}/${dbName}?sslmode=disable`;
const apiPort = rootEnv.SERVER_PORT || "8080";
const appUrl = rootEnv.APP_URL || "http://localhost:3000";

const services = [
  {
    name: "auth",
    cwd: path.join(rootDir, "auth"),
    cmd: bunBin,
    args: ["run", "dev"],
    env: {
      ...process.env,
      ...authFileEnv,
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: "3001",
      APP_URL: appUrl,
      AUTH_BASE_URL: rootEnv.AUTH_BASE_URL || appUrl,
      BETTER_AUTH_DATABASE_URL: localDbUrl,
      BETTER_AUTH_COOKIE_DOMAIN: "",
    },
  },
  {
    name: "api",
    cwd: path.join(rootDir, "api"),
    cmd: airBin,
    args: ["-c", path.join(__dirname, "air.windows.toml")],
    env: {
      ...process.env,
      ...rootEnv,
      [pathKey]: effectivePath,
      GOARCH: "amd64",
      DATABASE_URL: localDbUrl,
      AUTH_UPSTREAM_URL: "http://127.0.0.1:3001",
      AUTH_BASE_URL: rootEnv.AUTH_BASE_URL || appUrl,
      AUTH_SECURE_COOKIES: "false",
      BETTER_AUTH_COOKIE_DOMAIN: "",
      PAYOS_CLIENT_ID: rootEnv.PAYOS_CLIENT_ID || "local-development",
      PAYOS_API_KEY: rootEnv.PAYOS_API_KEY || "local-development",
      PAYOS_CHECKSUM_KEY: rootEnv.PAYOS_CHECKSUM_KEY || "local-development",
      LLM_API_KEY: rootEnv.LLM_API_KEY || "local-development",
      S3_ACCESS_KEY_ID: rootEnv.S3_ACCESS_KEY_ID || "local-development",
      S3_SECRET_ACCESS_KEY: rootEnv.S3_SECRET_ACCESS_KEY || "local-development",
      SERVER_HOST: "0.0.0.0",
      SERVER_PORT: apiPort,
    },
  },
  {
    name: "web",
    cwd: path.join(rootDir, "frontend"),
    cmd: bunBin,
    args: ["run", "dev:container"],
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_API_BASE_URL:
        rootEnv.NEXT_PUBLIC_API_BASE_URL || `http://localhost:${apiPort}`,
      NEXT_PUBLIC_AVATURN_PROJECT_URL:
        rootEnv.NEXT_PUBLIC_AVATURN_PROJECT_URL || "https://rolecue.avaturn.dev",
      AUTH_SOCIAL_PROVIDERS: rootEnv.AUTH_SOCIAL_PROVIDERS || "",
      HOSTNAME: "0.0.0.0",
      PORT: "3002",
    },
  },
];

const children = [];
let shuttingDown = false;

function killTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  if (isWin) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore already exited
    }
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logLine("sys", "Stopping auth, api, and web...");
  for (const child of children) {
    killTree(child);
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

logLine(
  "sys",
  `Starting native services -> Web: ${appUrl} | API: http://localhost:${apiPort} | Auth: http://localhost:3001 | DB: ${dbHost}:${dbPort}`,
);
logLine("sys", "Press Ctrl+C once to stop all native services.");

for (const svc of services) {
  const child = spawn(svc.cmd, svc.args, {
    cwd: svc.cwd,
    env: svc.env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  children.push(child);

  let outBuf = "";
  child.stdout.on("data", (chunk) => {
    outBuf += chunk.toString("utf8");
    const lines = outBuf.split(/\r?\n/);
    outBuf = lines.pop() ?? "";
    if (lines.length) logLine(svc.name, lines.join("\n"));
  });

  let errBuf = "";
  child.stderr.on("data", (chunk) => {
    errBuf += chunk.toString("utf8");
    const lines = errBuf.split(/\r?\n/);
    errBuf = lines.pop() ?? "";
    if (lines.length) logLine(svc.name, lines.join("\n"), true);
  });

  child.on("error", (err) => {
    logLine("err", `${svc.name} failed to start: ${err.message}`, true);
  });

  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      logLine(
        "err",
        `${svc.name} exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "none"}).`,
        true,
      );
    }
  });
}
