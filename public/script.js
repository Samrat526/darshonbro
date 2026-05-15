const API_BASE = '';
let tokenMap = new Map();
const accountsDiv = document.getElementById('accountsList');
const tokenInput = document.getElementById('tokenInput');
const addBtn = document.getElementById('addBtn');

async function callApi(endpoint, body) {
    const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) alert(`Error: ${data.error || 'Unknown error'}`);
    return data;
}

async function loadTokensFromBackend() {
    try {
        const res = await fetch(`${API_BASE}/api/get-all-tokens`);
        if (!res.ok) throw new Error();
        const tokens = await res.json();
        tokenMap.clear();
        for (const t of tokens) tokenMap.set(t.prefix, t.token);
        console.log(`🔄 Loaded ${tokenMap.size} tokens from backend`);
    } catch (err) { console.warn('Could not load tokens from backend', err); }
}

async function fetchAccounts() {
    try {
        const res = await fetch(`${API_BASE}/api/accounts`);
        if (!res.ok) throw new Error();
        const accounts = await res.json();
        renderAccounts(accounts);
    } catch (err) { accountsDiv.innerHTML = '<div class="loading">❌ Cannot connect to server</div>'; }
}

function renderAccounts(accounts) {
    if (!accounts.length) { accountsDiv.innerHTML = '<div class="loading">No accounts added. Add a token above.</div>'; return; }
    let html = '';
    for (const acc of accounts) {
        const prefix = acc.tokenPrefix;
        const savedGuild = localStorage.getItem(`guild_${prefix}`) || '';
        const savedVoice = localStorage.getItem(`voice_${prefix}`) || '';
        const savedMsgChan = localStorage.getItem(`msgChan_${prefix}`) || '';
        const savedMsgText = localStorage.getItem(`msgText_${prefix}`) || '';
        html += `
        <div class="account-card" data-prefix="${prefix}">
            <div class="card-header"><span class="username">${escapeHtml(acc.tag)}</span><div><span class="status ${acc.status}">${acc.status}</span><button class="small-btn delete-btn" onclick="removeAccount('${prefix}')">🗑️</button></div></div>
            <div class="section-title">🎤 Voice control</div>
            <div class="voice-controls"><input type="text" id="guild-${prefix}" placeholder="Guild ID" value="${escapeHtml(savedGuild)}"><input type="text" id="voice-${prefix}" placeholder="Channel ID" value="${escapeHtml(savedVoice)}"><button class="small-btn primary" onclick="joinVoice('${prefix}')">Join</button><button class="small-btn" onclick="leaveVoice('${prefix}')">Leave</button></div>
            <div class="voice-controls"><button class="small-btn" onclick="setMute('${prefix}', true)">🔇 Mute</button><button class="small-btn" onclick="setMute('${prefix}', false)">🎤 Unmute</button><button class="small-btn" onclick="setDeafen('${prefix}', true)">🔞 Deafen</button><button class="small-btn" onclick="setDeafen('${prefix}', false)">👂 Undeafen</button></div>
            <div class="section-title">💬 Text message</div>
            <div class="send-message"><input type="text" id="msgChan-${prefix}" placeholder="Channel ID" value="${escapeHtml(savedMsgChan)}"><input type="text" id="msgText-${prefix}" placeholder="Message" value="${escapeHtml(savedMsgText)}"><button class="small-btn primary" onclick="sendMsg('${prefix}')">Send</button></div>
        </div>`;
    }
    accountsDiv.innerHTML = html;
    for (const acc of accounts) {
        const p = acc.tokenPrefix;
        const g = document.getElementById(`guild-${p}`);
        const v = document.getElementById(`voice-${p}`);
        const mc = document.getElementById(`msgChan-${p}`);
        const mt = document.getElementById(`msgText-${p}`);
        if (g) g.oninput = e => localStorage.setItem(`guild_${p}`, e.target.value);
        if (v) v.oninput = e => localStorage.setItem(`voice_${p}`, e.target.value);
        if (mc) mc.oninput = e => localStorage.setItem(`msgChan_${p}`, e.target.value);
        if (mt) mt.oninput = e => localStorage.setItem(`msgText_${p}`, e.target.value);
    }
}

function escapeHtml(str) { return str.replace(/[&<>]/g, m => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;' }[m])); }

window.removeAccount = async (prefix) => {
    const token = tokenMap.get(prefix);
    if (!token) return alert('Token not found. Please refresh the page and re‑add the account.');
    if (confirm(`Remove ${prefix}? This will log out the account and delete its token permanently.`)) {
        await callApi('/api/remove-account', { token });
        tokenMap.delete(prefix);
        ['guild', 'voice', 'msgChan', 'msgText'].forEach(field => localStorage.removeItem(`${field}_${prefix}`));
        fetchAccounts();
    }
};

window.joinVoice = async (prefix) => {
    const token = tokenMap.get(prefix);
    if (!token) return alert('Token missing. Please refresh the page or re‑add the account.');
    const guildId = document.getElementById(`guild-${prefix}`).value.trim();
    const channelId = document.getElementById(`voice-${prefix}`).value.trim();
    if (!guildId || !channelId) { alert('Please fill in both Guild ID and Channel ID'); return; }
    const mute = confirm('Mute on join?');
    const deafen = confirm('Deafen on join?');
    const res = await callApi('/api/join-voice', { token, guildId, channelId, mute, deafen });
    if (res.success) alert('✅ Joined voice channel'); else alert('❌ Failed: ' + (res.error || 'Unknown error'));
};

window.leaveVoice = async (prefix) => { const token = tokenMap.get(prefix); if (token) await callApi('/api/leave-voice', { token }); };
window.setMute = async (prefix, mute) => { const token = tokenMap.get(prefix); if (token) await callApi('/api/set-voice-state', { token, mute }); };
window.setDeafen = async (prefix, deafen) => { const token = tokenMap.get(prefix); if (token) await callApi('/api/set-voice-state', { token, deafen }); };
window.sendMsg = async (prefix) => {
    const token = tokenMap.get(prefix);
    if (!token) return alert('Token missing');
    const channelId = document.getElementById(`msgChan-${prefix}`).value.trim();
    const message = document.getElementById(`msgText-${prefix}`).value.trim();
    if (!channelId || !message) { alert('Channel ID and message cannot be empty'); return; }
    await callApi('/api/send-message', { token, channelId, message });
    document.getElementById(`msgText-${prefix}`).value = '';
    localStorage.setItem(`msgText_${prefix}`, '');
};

addBtn.addEventListener('click', async () => {
    const token = tokenInput.value.trim();
    if (!token) { alert('Please enter a Discord token'); return; }
    const res = await callApi('/api/add-account', { token });
    if (res.success) { const prefix = token.slice(0,10)+'...'; tokenMap.set(prefix, token); tokenInput.value = ''; fetchAccounts(); }
    else alert('Failed to add account: ' + (res.error || 'Unknown'));
});

(async () => { await loadTokensFromBackend(); await fetchAccounts(); setInterval(fetchAccounts, 10000); })();