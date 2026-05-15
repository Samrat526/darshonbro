require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Client } = require('discord.js-selfbot-youtsuho-v13');
const { joinVoiceChannel } = require('@discordjs/voice');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

const DATA_DIR = path.join(__dirname, 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'tokens.json');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

let accounts = []; // { token, client, tag, status, voiceConnection }

function loadTokens() {
    try {
        if (fs.existsSync(TOKEN_FILE)) {
            const tokens = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
            console.log(`📂 Loaded ${tokens.length} tokens from file.`);
            return tokens;
        }
    } catch (err) {
        console.error('Failed to load tokens file:', err);
    }
    return [];
}

function saveTokens() {
    const tokensToSave = accounts.map(acc => acc.token);
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokensToSave, null, 2));
    console.log(`💾 Saved ${tokensToSave.length} tokens to file.`);
}

async function loginAccount(token) {
    if (accounts.find(acc => acc.token === token)) return false;
    const client = new Client();
    try {
        await client.login(token);
        const tag = client.user.tag;
        accounts.push({
            token,
            client,
            tag,
            status: 'online',
            voiceConnection: null
        });
        console.log(`✅ Logged in as ${tag}`);
        client.on('disconnect', () => {
            const acc = accounts.find(a => a.token === token);
            if (acc) acc.status = 'offline';
        });
        return true;
    } catch (err) {
        console.error(`Login fail ${token.slice(0,10)}...`, err.message);
        return false;
    }
}

async function initAll() {
    const tokens = loadTokens();
    for (const t of tokens) {
        await loginAccount(t);
    }
}

function findAcc(token) { return accounts.find(a => a.token === token); }

// API Endpoints
app.post('/api/add-account', async (req, res) => {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Token required' });
    if (findAcc(token)) return res.status(400).json({ error: 'Already exists' });
    const ok = await loginAccount(token);
    if (ok) {
        saveTokens();
        const acc = findAcc(token);
        res.json({ success: true, tag: acc.tag });
    } else {
        res.status(500).json({ error: 'Invalid token' });
    }
});

app.post('/api/remove-account', async (req, res) => {
    const { token } = req.body;
    const idx = accounts.findIndex(a => a.token === token);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    const acc = accounts[idx];
    if (acc.voiceConnection) acc.voiceConnection.destroy();
    try { await acc.client.destroy(); } catch(e) {}
    accounts.splice(idx, 1);
    saveTokens();
    res.json({ success: true });
});

app.get('/api/accounts', (req, res) => {
    const safe = accounts.map(a => ({
        tag: a.tag,
        status: a.status,
        tokenPrefix: a.token.slice(0,10)+'...',
        inVoice: !!a.voiceConnection
    }));
    res.json(safe);
});

app.get('/api/get-all-tokens', (req, res) => {
    const tokensList = accounts.map(acc => ({
        prefix: acc.token.slice(0,10)+'...',
        token: acc.token
    }));
    res.json(tokensList);
});

app.post('/api/join-voice', async (req, res) => {
    const { token, guildId, channelId, mute = false, deafen = false } = req.body;
    const acc = findAcc(token);
    if (!acc) return res.status(404).json({ error: 'Account not found' });
    const guild = acc.client.guilds.cache.get(guildId);
    if (!guild) return res.status(400).json({ error: 'Invalid Guild ID' });
    const channel = guild.channels.cache.get(channelId);
    if (!channel?.isVoice()) return res.status(400).json({ error: 'Invalid Voice Channel' });
    try {
        if (acc.voiceConnection) acc.voiceConnection.destroy();
        const groupId = `voice-${acc.token.slice(-16)}`;
        const connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: channel.guild.id,
            adapterCreator: channel.guild.voiceAdapterCreator,
            group: groupId,
            selfMute: mute,
            selfDeaf: deafen
        });
        acc.voiceConnection = connection;
        res.json({ success: true, message: `Joined ${channel.name}` });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/leave-voice', (req, res) => {
    const { token } = req.body;
    const acc = findAcc(token);
    if (!acc || !acc.voiceConnection) return res.status(400).json({ error: 'Not in voice' });
    acc.voiceConnection.destroy();
    acc.voiceConnection = null;
    res.json({ success: true });
});

app.post('/api/set-voice-state', (req, res) => {
    const { token, mute, deafen } = req.body;
    const acc = findAcc(token);
    if (!acc || !acc.voiceConnection) return res.status(400).json({ error: 'Not in voice' });
    try {
        if (mute !== undefined) {
            acc.voiceConnection.state?.subscription?.player?.setSelfMute(mute);
        }
        if (deafen !== undefined) {
            acc.voiceConnection.state?.subscription?.player?.setSelfDeaf(deafen);
        }
        res.json({ success: true });
    } catch(err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/send-message', async (req, res) => {
    const { token, channelId, message } = req.body;
    const acc = findAcc(token);
    if (!acc) return res.status(404).json({ error: 'No account' });
    const ch = acc.client.channels.cache.get(channelId);
    if (!ch || (ch.type !== 'GUILD_TEXT' && ch.type !== 'DM')) {
        return res.status(400).json({ error: 'Invalid channel' });
    }
    try {
        await ch.send(message);
        res.json({ success: true });
    } catch(err) { res.status(500).json({ error: err.message }); }
});

app.get('/health', (req, res) => res.send('OK'));

setInterval(() => {
    fetch(`http://0.0.0.0:${PORT}/health`).catch(()=>{});
}, 25000);
setInterval(() => console.log('❤️ Master heartbeat'), 30000);

app.listen(PORT, '0.0.0.0', async () => {
    console.log(`🌐 Web panel at http://0.0.0.0:${PORT}`);
    await initAll();
});