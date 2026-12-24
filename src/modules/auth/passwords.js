// Passwords are stored only as argon2id hashes: the real password cannot be read back
const argon2 = require("argon2");
const { randomInt } = require("crypto");

const MIN_LENGTH = 10;
const MAX_LENGTH = 128;

const hashPassword = (password) => argon2.hash(password);
const verifyPassword = (hash, password) => argon2.verify(hash, password);

// Letters and digits that cannot be mistaken for each other (no 0 O 1 l I)
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
const randomPassword = (length = 14) =>
    Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

// Returns why a new password is not acceptable, or "" when it is fine
function passwordProblem(password, email = "") {
    if (password.length < MIN_LENGTH) {
        return `Use at least ${MIN_LENGTH} characters.`;
    }
    if (password.length > MAX_LENGTH) {
        return `Use at most ${MAX_LENGTH} characters.`;
    }
    if (email && password.toLowerCase() === email.toLowerCase()) {
        return "Do not use your email address as the password.";
    }
    return "";
}

// Checked when there is no real hash to check, so that an unknown email takes about as long
// as a wrong password and the two cannot be told apart by timing
let decoy;
async function spendHashTime(password) {
    decoy ??= hashPassword(randomPassword());
    await verifyPassword(await decoy, password);
}

module.exports = { MIN_LENGTH, MAX_LENGTH, hashPassword, verifyPassword, randomPassword, passwordProblem, spendHashTime };
