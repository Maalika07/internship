const API_BASE_URL = 'http://127.0.0.1:8000';
const WS_URL = 'ws://127.0.0.1:8000/ws/emergency';

const flightTableBody = document.getElementById('flight-table-body');
const activeFlightCount = document.getElementById('active-flight-count');
const chatHistory = document.getElementById('chat-history');
const chatInput = document.getElementById('chat-input');
const chatSendBtn = document.getElementById('chat-send-btn');
const tickerDisplay = document.getElementById('ticker-display');
const broadcastInput = document.getElementById('broadcast-input');
const broadcastBtn = document.getElementById('broadcast-btn');

async function fetchFlights() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/flights`);
        const flights = await response.json();
        
        activeFlightCount.textContent = flights.length;
        flightTableBody.innerHTML = '';

        flights.slice(0, 50).forEach(flight => {
            const tr = document.createElement('tr');
            
            let delayClass = 'delay-ok';
            let delayIcon = '<i class="fa-solid fa-circle-check"></i>';
            if (flight.departure_delay_minutes > 30) {
                delayClass = 'delay-critical';
                delayIcon = '<i class="fa-solid fa-triangle-exclamation"></i>';
            } else if (flight.departure_delay_minutes > 15) {
                delayClass = 'delay-warning';
                delayIcon = '<i class="fa-solid fa-clock"></i>';
            }

            const riskHtml = flight.maintenance_flag === 1 
                ? `<span class="tag-maint">Maint Req</span>` 
                : `<span style="color: var(--text-secondary);">Standard</span>`;

            tr.innerHTML = `
                <td class="flight-id">${flight.flight_id}</td>
                <td>${flight.terminal} - ${flight.gate_id}</td>
                <td class="${delayClass}">${delayIcon} ${flight.departure_delay_minutes} m</td>
                <td>${flight.weather_condition}</td>
                <td>${riskHtml}</td>
            `;
            flightTableBody.appendChild(tr);
        });

    } catch (error) {
        console.error("Failed to fetch flights:", error);
        flightTableBody.innerHTML = `<tr><td colspan="5" class="delay-critical">Error connecting to Neo4j database. Ensure FastAPI is running.</td></tr>`;
    }
}

function appendMessage(role, content, rlAction = null) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}-message`;

    const icon = role === 'user' ? 'fa-user' : 'fa-robot';
    
    let actionHtml = '';
    if (rlAction) {
        actionHtml = `<div class="rl-action"><i class="fa-solid fa-bolt"></i> EXECUTE: ${rlAction}</div>`;
    }

    msgDiv.innerHTML = `
        <div class="avatar"><i class="fa-solid ${icon}"></i></div>
        <div class="bubble">
            ${content}
            ${actionHtml}
        </div>
    `;
    
    chatHistory.appendChild(msgDiv);
    chatHistory.scrollTop = chatHistory.scrollHeight;
}

async function sendChatMessage() {
    const query = chatInput.value.trim();
    if (!query) return;

    appendMessage('user', query);
    chatInput.value = '';
    
    const loadingId = 'loading-' + Date.now();
    const loadingDiv = document.createElement('div');
    loadingDiv.id = loadingId;
    loadingDiv.className = 'message ai-message';
    loadingDiv.innerHTML = `<div class="avatar"><i class="fa-solid fa-spinner fa-spin"></i></div><div class="bubble" style="color: var(--text-secondary);">Analyzing topology...</div>`;
    chatHistory.appendChild(loadingDiv);

    try {
        const response = await fetch(`${API_BASE_URL}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: query })
        });
        
        const data = await response.json();
        
        document.getElementById(loadingId).remove();
        
        const rlAction = data.rl_recommendation ? data.rl_recommendation.action : null;
        appendMessage('ai', data.final_answer, rlAction);

    } catch (error) {
        console.error("Chat Error:", error);
        document.getElementById(loadingId).remove();
        appendMessage('ai', 'Error connecting to LangGraph Agent.');
    }
}

chatSendBtn.addEventListener('click', sendChatMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendChatMessage();
});

let ws;
function connectWebSocket() {
    ws = new WebSocket(WS_URL);
    
    ws.onmessage = function(event) {
        tickerDisplay.textContent = event.data;
        tickerDisplay.style.color = 'white';
        setTimeout(() => tickerDisplay.style.color = '#fecaca', 500);
    };

    ws.onclose = function() {
        setTimeout(connectWebSocket, 3000);
    };
}

function broadcastEmergency() {
    const msg = broadcastInput.value.trim();
    if (msg && ws && ws.readyState === WebSocket.OPEN) {
        const timestamp = new Date().toLocaleTimeString();
        ws.send(`[${timestamp}] ALERT: ${msg}`);
        broadcastInput.value = '';
    }
}

broadcastBtn.addEventListener('click', broadcastEmergency);
broadcastInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') broadcastEmergency();
});

document.addEventListener('DOMContentLoaded', () => {
    fetchFlights();
    connectWebSocket();
    setInterval(fetchFlights, 30000); 
});