// Google sign-in (Task 3.1) using the OAuth 2.0 authorization code flow.

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

const getConfig = () => ({
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI || "",
});

export const isGoogleConfigured = () => {
    const { clientId, clientSecret, redirectUri } = getConfig();
    return Boolean(clientId && clientSecret && redirectUri);
};

export const buildGoogleAuthUrl = (state) => {
    const { clientId, redirectUri } = getConfig();
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
    });
    return `${GOOGLE_AUTH_URL}?${params.toString()}`;
};

const decodeJwtPayload = (jwt) => {
    const parts = String(jwt || "").split(".");
    if (parts.length !== 3) throw new Error("Malformed ID token");
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
};

// The ID token comes straight from Google's token endpoint over TLS in
// exchange for our client secret, so its claims are checked but its
// signature does not need separate verification (OpenID Connect 3.1.3.7).
export const exchangeGoogleCode = async (code) => {
    const { clientId, clientSecret, redirectUri } = getConfig();
    const response = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: clientId,
            client_secret: clientSecret,
            redirect_uri: redirectUri,
            grant_type: "authorization_code",
        }),
    });
    if (!response.ok) {
        throw new Error(`Google token exchange failed with status ${response.status}`);
    }

    const { id_token: idToken } = await response.json();
    const claims = decodeJwtPayload(idToken);

    if (claims.aud !== clientId) throw new Error("ID token audience mismatch");
    if (!GOOGLE_ISSUERS.has(claims.iss)) throw new Error("ID token issuer mismatch");
    if (!claims.exp || claims.exp * 1000 <= Date.now()) throw new Error("ID token expired");
    if (!claims.sub) throw new Error("ID token has no subject");

    return {
        googleId: String(claims.sub),
        email: claims.email ? String(claims.email).toLowerCase() : null,
        emailVerified: claims.email_verified === true || claims.email_verified === "true",
        name: claims.name || "",
        picture: claims.picture || "",
    };
};
