// Run once to make your own admin login:   npm run create-admin
// It asks for the name, email and password here in the terminal. The password is never shown or saved as typed
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { randomBytes } = require("crypto");

const envFile = path.join(__dirname, "..", ".env");
require("dotenv").config({ path: envFile, quiet: true });

// The login cookie needs a secret. It is added to .env once and never printed
function ensureSessionSecret() {
    if (process.env.SESSION_SECRET) {
        return false;
    }
    const current = fs.existsSync(envFile) ? fs.readFileSync(envFile, "utf8") : "";
    const gap = current && !current.endsWith("\n") ? "\n" : "";
    fs.appendFileSync(envFile, `${gap}SESSION_SECRET=${randomBytes(32).toString("hex")}\n`);
    return true;
}

const interactive = Boolean(process.stdin.isTTY);
// When answers are piped in (used for testing) they are read one line at a time
let piped;
async function nextPipedLine() {
    if (!piped) {
        let text = "";
        for await (const chunk of process.stdin) {
            text += chunk;
        }
        piped = text.split(/\r?\n/);
    }
    return piped.shift() ?? "";
}

async function ask(question) {
    if (!interactive) {
        process.stdout.write(`${question}\n`);
        return (await nextPipedLine()).trim();
    }
    const reader = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => reader.question(question, (answer) => {
        reader.close();
        resolve(answer.trim());
    }));
}

// Shows * for each character typed
function askPassword(question) {
    if (!interactive) {
        process.stdout.write(`${question}\n`);
        return nextPipedLine();
    }
    const { stdin, stdout } = process;
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    return new Promise((resolve) => {
        let typed = "";
        const finish = () => {
            stdin.off("data", onData);
            stdin.setRawMode(false);
            stdin.pause();
            stdout.write("\n");
        };
        const onData = (keys) => {
            // Arrow keys and the like
            if (keys.startsWith("\u001b")) {
                return;
            }
            for (const key of keys) {
                if (key === "\r" || key === "\n") {
                    finish();
                    return resolve(typed);
                }
                if (key === "\u0003") {
                    finish();
                    process.exit(130);
                }
                if (key === "\b" || key === "\u007f") {
                    if (typed) {
                        typed = typed.slice(0, -1);
                        stdout.write("\b \b");
                    }
                } else if (key >= " ") {
                    typed += key;
                    stdout.write("*");
                }
            }
        };
        stdin.on("data", onData);
    });
}

async function main() {
    if (!process.env.DATABASE_URL) {
        console.error("DATABASE_URL is missing. Add it to .env first.");
        process.exitCode = 1;
        return;
    }
    const addedSecret = ensureSessionSecret();

    const { pool, logError } = require("../db/pool");
    const db = require("../src/db/client");
    const { createSuperAdmin, findByEmail } = require("../src/modules/auth/bootstrap");
    const { passwordProblem } = require("../src/modules/auth/passwords");
    const { rootError } = require("../src/shared/errors");

    try {
        const { rows } = await pool.query("SELECT to_regclass('staff_users') IS NOT NULL AS ready");
        if (!rows[0].ready) {
            console.error("The staff tables are not there yet. Run  npm run migrate  first.");
            process.exitCode = 1;
            return;
        }
        console.log("\nCreate the Super Admin login for Hotel A.K. International\n");

        const email = (await ask("Your email (you will log in with it): ")).toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) {
            console.error("That is not a valid email address. Run the command again.");
            process.exitCode = 1;
            return;
        }
        const existing = await findByEmail(db, email);
        let fullName = "";
        if (existing) {
            const answer = await ask("This account already exists. Set a new password and make it Super Admin? (yes/no): ");
            if (answer.toLowerCase() !== "yes") {
                console.log("Nothing was changed.");
                return;
            }
        } else {
            fullName = await ask("Your full name: ");
            if (!fullName || fullName.length > 120) {
                console.error("Enter a name of up to 120 characters. Run the command again.");
                process.exitCode = 1;
                return;
            }
        }

        let password = "";
        for (let attempt = 0; attempt < 3; attempt += 1) {
            password = await askPassword("Password (at least 10 characters): ");
            const problem = passwordProblem(password, email)
                || ((await askPassword("Type the password again: ")) === password ? "" : "The two passwords do not match.");
            if (!problem) {
                break;
            }
            console.log(problem);
            password = "";
        }
        if (!password) {
            console.error("No login was created. Run the command again.");
            process.exitCode = 1;
            return;
        }

        await createSuperAdmin(db, { fullName, email, password });
        console.log("\nDone. Your Super Admin login is ready.");
        console.log(`Start the website (npm start) and open  http://localhost:${process.env.PORT || 1000}/admin`);
        if (addedSecret) {
            console.log("A SESSION_SECRET was added to .env. Restart the website if it is already running.");
        }
    } catch (err) {
        logError("Could not create the Super Admin:", rootError(err));
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

main();
