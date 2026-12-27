import { config } from "zod";

// The page's content policy forbids code made from text. Zod tries it when a schema is made, so this is imported first.
config({ jitless: true });
