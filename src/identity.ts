import { z } from "zod";
import { ShopError, type ShopErrorCode } from "./errors.ts";

/** Accounts, held by Pluggie Auth. The app sees an id, a name and an address, and never stores a password. */

export interface Account {
  id: string;
  name: string;
  email: string;
  /** Ends the session at Pluggie when the person signs out. */
  refreshToken: string;
}

export interface Identity {
  signUp(input: SignUpInput): Promise<Account>;
  signIn(input: SignInInput): Promise<Account>;
  /** What the sign-in pages may offer to people who come back to `origin`. */
  options(origin: string): Promise<SignInOptions>;
  googleUrl(returnTo: string): string;
  /** Trades the one-time code Google sign-in comes back with. */
  redeem(code: string): Promise<Account>;
  signOut(refreshToken: string): Promise<void>;
  remove(userId: string): Promise<void>;
}

export interface SignInOptions {
  google: boolean;
  /** Whether Auth sends people back to this shop. */
  returns: boolean;
  /** Text the sign-in pages must show while Pluggie's shared keys are in use. */
  notice: string | null;
}
const optionsAnswer = z.object({
  methods: z.object({ google: z.boolean() }),
  sharedConnections: z.array(z.string()),
  notice: z.string().nullable(),
});

const email = z.email("That e-mail address looks incomplete").max(320);
export const signInInput = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(200),
});
export type SignInInput = z.infer<typeof signInInput>;
export const signUpInput = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(100),
  email,
  password: z.string().min(10, "Use at least 10 characters").max(200),
});
export type SignUpInput = z.infer<typeof signUpInput>;

const signedIn = z.object({
  refreshToken: z.string(),
  user: z.object({ id: z.string(), email: z.string().nullish(), name: z.string().nullish() }),
});
const secondStep = z.object({ status: z.literal("mfa_required") });
const refusal = z.object({ code: z.string(), error: z.string().optional() });

const REFUSALS: Record<string, [ShopErrorCode, string]> = {
  E_AUTH_INVALID_CREDENTIALS: ["sign_in", "That e-mail and password do not match."],
  E_AUTH_LOCKED: ["busy", "Too many attempts. Wait a few minutes, then try again."],
  E_AUTH_RATE_LIMITED: ["busy", "Too many attempts. Wait a minute, then try again."],
  E_AUTH_EMAIL_TAKEN: [
    "conflict",
    "There is already an account with that e-mail. Sign in instead.",
  ],
  E_AUTH_USER_DISABLED: ["forbidden", "This account is closed."],
  E_AUTH_SIGN_UP_CLOSED: ["forbidden", "New accounts are closed for the moment."],
  E_AUTH_WEAK_PASSWORD: ["invalid", "Choose a longer or less common password."],
  E_AUTH_CODE_INVALID: ["sign_in", "That sign-in ran out of time. Start again."],
  E_AUTH_INVALID_INPUT: ["invalid", "Check the e-mail address and password."],
};

export function createIdentity(
  baseUrl: string,
  environment: string,
  token: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Identity {
  const door = `${baseUrl}/api/v1/_svc/auth`;
  const post = async (path: string, body: unknown): Promise<Response> => {
    const res = await fetchFn(`${door}/id/${environment}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return res;
    const text = await res.text();
    const code = refusalCode(text);
    const known = code ? REFUSALS[code] : undefined;
    if (known) throw new ShopError(...known);
    throw new Error(`auth ${path} refused: ${res.status} ${code ?? text.slice(0, 200)}`);
  };
  const enter = async (
    path: string,
    body: { email?: string; password?: string; name?: string; code?: string },
  ): Promise<Account> => {
    const answer: unknown = await (await post(path, body)).json();
    if (secondStep.safeParse(answer).success)
      throw new ShopError(
        "forbidden",
        "This account uses two-step sign-in, which Loomhaven does not offer yet.",
      );
    const { user, refreshToken } = signedIn.parse(answer);
    const address = user.email ?? body.email ?? "";
    return {
      id: user.id,
      email: address,
      name: user.name || body.name || address.split("@")[0] || "Shopper",
      refreshToken,
    };
  };
  return {
    signUp: (input) => enter("/sign-up", input),
    signIn: (input) => enter("/sign-in", input),
    async options(origin) {
      const res = await fetchFn(`${door}/id/${environment}/options`, { headers: { origin } });
      if (!res.ok) throw new Error(`auth options refused: ${res.status}`);
      const { methods, sharedConnections, notice } = optionsAnswer.parse(await res.json());
      // Auth names this origin only when people may be sent back to it.
      const returns = res.headers.get("access-control-allow-origin") === origin;
      const google = returns && (methods.google || sharedConnections.includes("google"));
      return { google, returns, notice: google ? notice : null };
    },
    googleUrl: (returnTo) =>
      `${door}/id/${environment}/authorize/google?redirect_to=${encodeURIComponent(returnTo)}`,
    redeem: (code) => enter("/handoff", { code }),
    async signOut(refreshToken) {
      await post("/sign-out", { refreshToken });
    },
    async remove(userId) {
      const res = await fetchFn(`${door}/v1/users/${encodeURIComponent(userId)}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`auth could not remove the account: ${res.status}`);
    },
  };
}

function refusalCode(text: string): string | undefined {
  try {
    return refusal.parse(JSON.parse(text)).code;
  } catch {
    return undefined;
  }
}
