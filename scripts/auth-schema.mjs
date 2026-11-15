// Prints the SQL Better Auth needs for worker/auth.js's options (users, sessions, accounts,
// verifications; the username column). Run it again after changing those options and put what is new
// into a new file in migrations/: `node scripts/auth-schema.mjs`.

import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../worker/auth.js";

const { compileMigrations } = await getMigrations({ ...authOptions({ DEV_EMAIL: "1", BETTER_AUTH_SECRET: "x" }), database: new DatabaseSync(":memory:") });
console.log(await compileMigrations());
