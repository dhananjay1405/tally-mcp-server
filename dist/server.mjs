import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import crypto from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { registerMcpServer } from './mcp.mjs';
const mcpPort = parseInt(process.env.PORT || '3000');
const mcpDomain = process.env.MCP_DOMAIN || 'http://localhost:3000';
const __dirname = import.meta.dirname;
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
const authPassword = process.env.PASSWORD || 'password';
// optional file to keep registered clients and tokens across server restarts (remote MCP server only)
const sessionFile = process.env.SESSION_FILE ? path.resolve(process.env.SESSION_FILE) : '';
const registeredClients = Object.create(null);
const authorizationCodes = Object.create(null);
const accessTokens = Object.create(null); // keyed by SHA-256 of the access token
const refreshTokens = new Map(); // SHA-256 of the refresh token -> client_id
const transports = {};
// Helper function to generate secure tokens
const generateSecureToken = (bytes = 32) => {
    return crypto.randomBytes(bytes).toString('base64url');
};
// Helper function to hash tokens and client secrets, so that only hashes are kept in memory and in the session file
const hashToken = (token) => {
    return crypto.createHash('sha256').update(token).digest('base64url');
};
// Load registered clients and tokens saved by an earlier run, if SESSION_FILE is set
const loadSessions = () => {
    if (!sessionFile || !fs.existsSync(sessionFile))
        return;
    try {
        const saved = JSON.parse(fs.readFileSync(sessionFile, 'utf-8'));
        const now = Date.now();
        for (const [clientId, client] of Object.entries(saved.clients ?? {}))
            registeredClients[clientId] = client;
        for (const [tokenHash, token] of Object.entries(saved.accessTokens ?? {})) {
            if (token.expires_at > now)
                accessTokens[tokenHash] = token;
        }
        for (const [tokenHash, clientId] of Object.entries(saved.refreshTokens ?? {})) {
            if (registeredClients[clientId])
                refreshTokens.set(tokenHash, clientId);
        }
        console.log(`Loaded ${Object.keys(registeredClients).length} client(s) and their tokens from ${sessionFile}`);
    }
    catch (err) {
        console.error(`Unable to load session file ${sessionFile}, starting without saved sessions:`, err);
    }
};
// Save registered clients and tokens, if SESSION_FILE is set; written to a temporary file first so a crash never leaves a half-written file
const saveSessions = () => {
    if (!sessionFile)
        return;
    try {
        const content = JSON.stringify({
            version: 1,
            clients: registeredClients,
            accessTokens: accessTokens,
            refreshTokens: Object.fromEntries(refreshTokens)
        });
        const tempFile = `${sessionFile}.tmp`;
        fs.writeFileSync(tempFile, content, { encoding: 'utf-8', mode: 0o600 });
        fs.renameSync(tempFile, sessionFile);
    }
    catch (err) {
        console.error(`Unable to save session file ${sessionFile}:`, err);
    }
};
loadSessions();
// Helper function to verify PKCE
const verifyPKCE = (verifier, challenge, method) => {
    if (method !== 'S256')
        return false;
    const hash = crypto.createHash('sha256').update(verifier).digest('base64url');
    return hash === challenge;
};
// Cleanup expired items periodically
setInterval(() => {
    const now = Date.now();
    // Clean expired auth codes
    for (const [code, data] of Object.entries(authorizationCodes)) {
        if (data.expires_at <= now) {
            delete authorizationCodes[code];
        }
    }
    // Clean expired access tokens
    let isTokenRemoved = false;
    for (const [tokenHash, data] of Object.entries(accessTokens)) {
        if (data.expires_at <= now) {
            delete accessTokens[tokenHash];
            isTokenRemoved = true;
        }
    }
    if (isTokenRemoved)
        saveSessions();
}, 60000); // Run every minute
// Handle POST requests for client-to-server communication
const handleMcpRequest = async (req, res) => {
    const handleUnauthorized = () => {
        res.status(401).json({
            jsonrpc: '2.0',
            error: {
                code: -32000,
                message: 'Unauthorized: No valid authentication token provided',
            },
            id: null,
        });
    };
    // Check for authentication header Bearer
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        handleUnauthorized();
        return;
    }
    // Extract and validate token
    const token = authHeader.split(' ')[1];
    const tokenData = accessTokens[hashToken(token)];
    if (!tokenData || tokenData.expires_at <= Date.now()) {
        handleUnauthorized();
        return;
    }
    // Check for existing session ID
    const sessionId = req.headers['mcp-session-id'];
    let transport;
    if (sessionId && transports[sessionId]) {
        // Reuse existing transport
        transport = transports[sessionId];
    }
    else if (!sessionId && isInitializeRequest(req.body)) {
        // New initialization request
        transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: () => crypto.randomUUID(),
            onsessioninitialized: (sessionId) => {
                // Store the transport by session ID
                transports[sessionId] = transport;
            },
            // DNS rebinding protection is disabled by default for backwards compatibility. If you are running this server
            // locally, make sure to set:
            // enableDnsRebindingProtection: true,
            allowedHosts: [mcpDomain],
        });
        // Clean up transport when closed
        transport.onclose = () => {
            if (transport.sessionId) {
                delete transports[transport.sessionId];
            }
        };
        const mcpServer = await registerMcpServer(); // Register the MCP server
        await mcpServer.connect(transport); // Connect the MCP server to the transport
    }
    else if (sessionId) {
        // Unknown session, for example after a server restart: as per MCP specification respond with 404, so that the client starts a new session
        res.status(404).json({
            jsonrpc: '2.0',
            error: {
                code: -32001,
                message: 'Session not found',
            },
            id: null,
        });
        return;
    }
    else {
        // Invalid request
        res.status(400).json({
            jsonrpc: '2.0',
            error: {
                code: -32000,
                message: 'Bad Request: No valid session ID provided',
            },
            id: null,
        });
        return;
    }
    // Handle the request
    await transport.handleRequest(req, res, req.body);
};
app.post('/mcp', handleMcpRequest);
// Reusable handler for GET and DELETE requests
const handleSessionRequest = async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    if (!sessionId) {
        res.status(400).send('Missing session ID');
        return;
    }
    if (!transports[sessionId]) {
        res.status(404).send('Session not found'); // as per MCP specification, the client then starts a new session
        return;
    }
    const transport = transports[sessionId];
    await transport.handleRequest(req, res);
};
// Handle GET requests for server-to-client notifications via SSE
app.get('/mcp', handleSessionRequest);
// Handle DELETE requests for session termination
app.delete('/mcp', handleSessionRequest);
const handleOAuthProtectedResource = (req, res) => {
    res.status(200).json({
        resource: `${mcpDomain}/mcp`,
        authorization_servers: [`${mcpDomain}`],
        bearer_methods_supported: ['header'],
        scopes_supported: ['email']
    });
};
app.get('/.well-known/oauth-protected-resource', handleOAuthProtectedResource);
app.get('/.well-known/oauth-protected-resource/mcp', handleOAuthProtectedResource);
const handleOAuthAuthorizationServer = (req, res) => {
    res.status(200).json({
        issuer: mcpDomain,
        authorization_endpoint: `${mcpDomain}/authorize`,
        token_endpoint: `${mcpDomain}/token`,
        registration_endpoint: `${mcpDomain}/register`,
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
        code_challenge_methods_supported: ['S256']
    });
};
// Handle OAuth Authorization Server
app.get('/.well-known/oauth-authorization-server', handleOAuthAuthorizationServer);
app.post('/register', (req, res) => {
    const clientId = generateSecureToken(16);
    const clientName = req.body['client_name'] || 'Unnamed Client';
    const redirectUris = req.body['redirect_uris'] || [];
    const authMethod = req.body['token_endpoint_auth_method'] || 'client_secret_basic';
    if (!Array.isArray(redirectUris) || redirectUris.length === 0) {
        return res.status(400).json({ error: 'redirect_uris must be a non-empty array' });
    }
    if (!['client_secret_basic', 'client_secret_post', 'none'].includes(authMethod)) {
        return res.status(400).json({ error: 'invalid_client_metadata', error_description: 'Unsupported token endpoint authentication method' });
    }
    const clientSecret = authMethod === 'none' ? undefined : generateSecureToken(32);
    registeredClients[clientId] = {
        client_id: clientId,
        client_name: clientName,
        client_secret_hash: clientSecret === undefined ? undefined : hashToken(clientSecret),
        token_endpoint_auth_method: authMethod,
        redirect_uris: redirectUris
    };
    saveSessions();
    res.status(200).json({
        client_id: clientId,
        client_name: clientName,
        client_secret: clientSecret,
        token_endpoint_auth_method: authMethod,
        redirect_uris: redirectUris
    });
});
app.post('/authorize', (req, res) => {
    const clientId = req.body['client_id'];
    const redirectUri = req.body['redirect_uri'];
    const codeChallenge = req.body['code_challenge'];
    const codeChallengeMethod = req.body['code_challenge_method'];
    const password = req.body['password'];
    if (!clientId || !password) {
        return res.status(400).json({ error: 'Missing client_id or password' });
    }
    // Validate client credentials
    let isValidated = (password == authPassword);
    if (isValidated) {
        // Generate authorization code
        const code = generateSecureToken(32);
        authorizationCodes[code] = {
            code,
            client_id: clientId,
            redirect_uri: redirectUri,
            code_challenge: codeChallenge,
            code_challenge_method: codeChallengeMethod,
            expires_at: Date.now() + 600000 // 10 minutes
        };
        res.status(200).json({ status: isValidated, code });
    }
    else {
        res.status(200).json({ status: isValidated, code: undefined });
    }
});
app.get('/authorize', async (req, res) => {
    const clientId = req.query.client_id;
    const redirectUri = req.query.redirect_uri;
    const codeChallenge = req.query.code_challenge;
    const codeChallengeMethod = req.query.code_challenge_method;
    const responseType = req.query.response_type;
    // Validate required parameters
    if (!clientId || !redirectUri || !codeChallenge || !responseType) {
        return res.status(400).json({
            error: 'invalid_request',
            error_description: 'Missing required parameters'
        });
    }
    if (responseType !== 'code') {
        return res.status(400).json({
            error: 'unsupported_response_type',
            error_description: 'Only "code" response type is supported'
        });
    }
    if (codeChallengeMethod !== 'S256') {
        return res.status(400).json({
            error: 'invalid_request',
            error_description: 'Only S256 code challenge method is supported'
        });
    }
    // Validate client
    const client = registeredClients[clientId];
    if (!client) {
        return res.status(400).json({
            error: 'invalid_client',
            error_description: 'Unknown client_id'
        });
    }
    // Validate redirect URI
    if (!client.redirect_uris.includes(redirectUri)) {
        return res.status(400).json({
            error: 'invalid_request',
            error_description: 'Invalid redirect_uri'
        });
    }
    res.status(200).header('Content-Type', 'text/html').sendFile(path.join(__dirname, '../authorize.html'));
});
app.post('/token', (req, res) => {
    const grantType = req.body['grant_type'];
    const code = req.body['code'];
    const redirectUri = req.body['redirect_uri'];
    let clientId = req.body['client_id'];
    let clientSecret = req.body['client_secret'];
    const codeVerifier = req.body['code_verifier'];
    const authHeader = req.headers['authorization'];
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    if (authHeader) {
        if (!authHeader.startsWith('Basic ') || clientId || clientSecret) {
            return res.status(401).json({ error: 'invalid_client', error_description: 'Invalid client authentication' });
        }
        const credentials = Buffer.from(authHeader.slice(6), 'base64').toString('utf-8');
        const separator = credentials.indexOf(':');
        if (separator < 0) {
            return res.status(401).json({ error: 'invalid_client', error_description: 'Invalid client authentication' });
        }
        clientId = credentials.slice(0, separator);
        clientSecret = credentials.slice(separator + 1);
    }
    const client = typeof clientId === 'string' ? registeredClients[clientId] : undefined;
    const clientSecretHash = typeof clientSecret === 'string' ? hashToken(clientSecret) : undefined;
    if (!client ||
        (client.token_endpoint_auth_method === 'none' && (authHeader || clientSecret)) ||
        (client.token_endpoint_auth_method === 'client_secret_basic' && (!authHeader || clientSecretHash !== client.client_secret_hash)) ||
        (client.token_endpoint_auth_method === 'client_secret_post' && (authHeader || clientSecretHash !== client.client_secret_hash))) {
        return res.status(401).json({ error: 'invalid_client', error_description: 'Invalid client authentication' });
    }
    if (grantType === 'refresh_token') {
        const refreshToken = req.body['refresh_token'];
        if (typeof refreshToken !== 'string' || !refreshToken) {
            return res.status(400).json({ error: 'invalid_request', error_description: 'Missing refresh token' });
        }
        if (refreshTokens.get(hashToken(refreshToken)) !== client.client_id) {
            return res.status(400).json({ error: 'invalid_grant', error_description: 'Invalid refresh token' });
        }
        refreshTokens.delete(hashToken(refreshToken));
    }
    else if (grantType === 'authorization_code') {
        // Validate required parameters
        if (typeof code !== 'string' || typeof redirectUri !== 'string' || typeof codeVerifier !== 'string' ||
            !code || !redirectUri || !codeVerifier) {
            return res.status(400).json({
                error: 'invalid_request',
                error_description: 'Missing required parameters'
            });
        }
        // Validate authorization code
        const authCode = authorizationCodes[code];
        if (!authCode) {
            return res.status(400).json({
                error: 'invalid_grant',
                error_description: 'Invalid or expired authorization code'
            });
        }
        // Check expiration
        if (authCode.expires_at <= Date.now()) {
            delete authorizationCodes[code];
            return res.status(400).json({
                error: 'invalid_grant',
                error_description: 'Authorization code expired'
            });
        }
        // Validate client and redirect URI match
        if (authCode.client_id !== clientId || authCode.redirect_uri !== redirectUri) {
            return res.status(400).json({
                error: 'invalid_grant',
                error_description: 'Authorization code mismatch'
            });
        }
        // Verify PKCE
        if (!verifyPKCE(codeVerifier, authCode.code_challenge, authCode.code_challenge_method)) {
            return res.status(400).json({
                error: 'invalid_grant',
                error_description: 'Invalid code verifier'
            });
        }
        // Delete the used authorization code
        delete authorizationCodes[code];
    }
    else {
        return res.status(400).json({
            error: 'unsupported_grant_type',
            error_description: 'Only authorization_code and refresh_token grant types are supported'
        });
    }
    const accessToken = generateSecureToken(32);
    const refreshToken = generateSecureToken(32);
    const expiresIn = 3600; // 1 hour
    accessTokens[hashToken(accessToken)] = {
        client_id: client.client_id,
        expires_at: Date.now() + (expiresIn * 1000)
    };
    refreshTokens.set(hashToken(refreshToken), client.client_id);
    saveSessions();
    res.json({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: expiresIn,
        refresh_token: refreshToken
    });
});
// Start MCP Server listener
app.listen(mcpPort, () => console.log(`MCP Server started on port ${mcpPort}`));
//# sourceMappingURL=server.mjs.map