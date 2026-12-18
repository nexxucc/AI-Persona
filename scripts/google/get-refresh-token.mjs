#!/usr/bin/env node
/**
 * One-time Google sign-in for calendar booking.
 *
 * Needs a Google Cloud OAuth client of type "Desktop app". Run with
 * GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET set, open the printed link, sign
 * in with the calendar's Google account and allow access. The refresh token is
 * written to local-data/google-refresh-token.txt (gitignored) and never
 * printed, so it can be piped straight into `wrangler secret put`.
 */
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";

const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const outputPath = "local-data/google-refresh-token.txt";

if (!clientId || !clientSecret) {
	console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.");
	process.exit(1);
}

const server = createServer(async (request, response) => {
	const url = new URL(request.url ?? "/", redirectUri);
	const code = url.searchParams.get("code");

	if (!code) {
		response.end(url.searchParams.get("error") ?? "No code received.");
		return;
	}

	const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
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
	const tokens = await tokenResponse.json();

	if (!tokens.refresh_token) {
		response.end("Google returned no refresh token. Check the terminal.");
		console.error("No refresh token:", tokens.error ?? tokenResponse.status, tokens.error_description ?? "");
		server.close();
		process.exitCode = 1;
		return;
	}

	mkdirSync("local-data", { recursive: true });
	writeFileSync(outputPath, tokens.refresh_token, { mode: 0o600 });
	response.end("Done. You can close this tab.");
	console.log(`Saved the refresh token to ${outputPath} (scope: ${tokens.scope}).`);
	server.close();
});

let redirectUri = "";

server.listen(0, "127.0.0.1", () => {
	redirectUri = `http://127.0.0.1:${server.address().port}`;
	const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
	authUrl.search = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirectUri,
		response_type: "code",
		scope: "https://www.googleapis.com/auth/calendar",
		access_type: "offline",
		prompt: "consent",
	}).toString();
	console.log(`Open this link and allow calendar access:\n\n${authUrl}\n`);
});
