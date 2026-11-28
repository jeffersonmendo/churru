// Trusted local operator tool. No administrator registration endpoint exists.
import { createInterface } from "node:readline/promises";
import { emitKeypressEvents } from "node:readline";
import { stdin, stdout } from "node:process";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
const cli = JSON.parse(
  execFileSync("supabase", ["status", "--output", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }),
);
if (!["localhost", "127.0.0.1"].includes(new URL(cli.API_URL).hostname))
  throw new Error("This tool only provisions the local Churru database.");
if (!stdin.isTTY)
  throw new Error("Run this command in an interactive terminal.");
const prompt = createInterface({ input: stdin, output: stdout });
const email = (await prompt.question("Owner email: ")).trim();
prompt.close();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  throw new Error("Enter a valid email.");
async function secret(label) {
  stdout.write(label);
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.resume();
  let value = "";
  return await new Promise((resolve, reject) => {
    const listener = (str, key) => {
      if (key?.ctrl && key.name === "c") {
        cleanup();
        reject(new Error("Cancelled"));
      } else if (key?.name === "return") {
        cleanup();
        resolve(value);
      } else if (key?.name === "backspace") {
        value = value.slice(0, -1);
      } else if (!key?.ctrl && !key?.meta && str && str.codePointAt(0) >= 32) {
        value += str;
      }
    };
    function cleanup() {
      stdin.off("keypress", listener);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    }
    stdin.on("keypress", listener);
  });
}
const password = await secret("Password (12+ characters, hidden): ");
if (password.length < 12 || password.length > 128)
  throw new Error("Use 12 to 128 characters.");
const confirmation = await secret("Confirm password (hidden): ");
if (password !== confirmation) throw new Error("Passwords do not match.");
const client = createClient(cli.API_URL, cli.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await client.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (error) throw new Error(error.message);
try {
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_churru",
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-Atq",
    ],
    {
      input: `insert into churru_private.admin_members(user_id,role) values('${data.user.id}','owner');`,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
} catch (error) {
  await client.auth.admin.deleteUser(data.user.id);
  throw error;
}
console.log("Local owner created. Sign in at http://localhost:3000/login.");
