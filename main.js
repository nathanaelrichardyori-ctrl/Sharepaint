/*
SharePaint - Multi-user painting app
- Strokes stored in roomState for persistence and easy erasing.
- Eraser tool deletes stroke IDs from roomState.
- Hover detection shows creator name.
*/

const canvas = document.getElementById('canvas');
const colorInput = document.getElementById('color');
const sizeInput = document.getElementById('size');
const clearBtn = document.getElementById('clear');
const statusEl = document.getElementById('status');
const peersEl = document.getElementById('peers');
const coordsEl = document.getElementById('coords');
const brushToolBtn = document.getElementById('tool-brush');
const eraserToolBtn = document.getElementById('tool-eraser');
const panToolBtn = document.getElementById('tool-pan');
const rulesBtn = document.getElementById('btn-rules');
const controlsBtn = document.getElementById('btn-controls');
const musicMenuBtn = document.getElementById('btn-music-menu');
const serverMenuBtn = document.getElementById('btn-server-menu');
const chatToggleBtn = document.getElementById('btn-chat-toggle');
const playersToggleBtn = document.getElementById('btn-players-toggle');
const closeChatBtn = document.getElementById('btn-close-chat');
const closePlayersBtn = document.getElementById('btn-close-players');
const chatPanel = document.getElementById('chat-panel');
const adminPanel = document.getElementById('admin-panel');
const resumeSetupBtn = document.getElementById('btn-resume-setup');
const rulesModal = document.getElementById('rules-modal');
const controlsModal = document.getElementById('controls-modal');
const musicModal = document.getElementById('music-modal');
const tooltip = document.getElementById('name-tooltip');
const setupModal = document.getElementById('setup-modal');
const connectBtn = document.getElementById('btn-connect');
const regionSelect = document.getElementById('region-select');

// Music Elements
const musicSelectSetup = document.getElementById('music-select-setup');
const volumeSliderSetup = document.getElementById('volume-slider-setup');
const musicSelectMain = document.getElementById('music-select-main');
const volumeSliderMain = document.getElementById('volume-slider-main');
const serverNameInput = document.getElementById('server-name');
const createPrivateBtn = document.getElementById('btn-create-private');
const rightPanel = document.getElementById('right-panel');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const playerList = document.getElementById('player-list');
const paletteEl = document.getElementById('color-palette');

let ctx;
let drawing = false;
let panning = false;
let currentTool = 'brush'; // 'brush', 'eraser', 'pan'
let viewOffset = { x: 0, y: 0 };
let lastPointerPos = { x: 0, y: 0 };
let scale = 1.0;
const MIN_SCALE = 0.1;
const MAX_SCALE = 10.0;
let currentStroke = null;
let strokes = {}; // id -> stroke object
let dpr = Math.max(1, window.devicePixelRatio || 1);
let currentServer = 'public';

let room;

// Audio logic
const audioTracks = {
  minecraft: '/minecraftmusic.mp3',
  mii1: '/Mii Editor - Mii Maker (Wii U) Music [ ezmp3.cc ] (1).mp3',
  mii2: '/Mii Editor - Mii Maker (Wii U) Music [ ezmp3.cc ] (2).mp3',
  mii3: '/Mii Editor - Mii Maker (Wii U) Music [ ezmp3.cc ] (3).mp3',
  wiishop: '/Wii-Shop-Background-Music.mp3',
  floppa: '/Raise_A_Floppa_Soundtrack_[_YouConvert.net_].mp3',
  elevator: '/Elevator Music.mp3'
};

let currentAudio = null;
let currentVolume = 0.5;
let currentTrackKey = 'none';

function playTrack(key) {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  
  currentTrackKey = key;
  if (key === 'none' || !audioTracks[key]) return;

  currentAudio = new Audio(audioTracks[key]);
  currentAudio.loop = true;
  currentAudio.volume = currentVolume;
  currentAudio.play().catch(e => console.log("Autoplay blocked or audio error", e));
}

function updateVolume(val) {
  currentVolume = parseFloat(val);
  if (currentAudio) {
    currentAudio.volume = currentVolume;
  }
}

function syncMusicInputs(key, volume) {
  musicSelectSetup.value = key;
  musicSelectMain.value = key;
  volumeSliderSetup.value = volume;
  volumeSliderMain.value = volume;
}

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  canvas.style.width = rect.width + 'px';
  canvas.style.height = rect.height + 'px';
  redrawAll();
}

function redrawAll() {
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  
  // Update transform to include zoom scale
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  ctx.clearRect(0, 0, rect.width / scale, rect.height / scale);
  
  ctx.save();
  ctx.translate(-viewOffset.x, -viewOffset.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Draw all committed strokes from roomState (filtered by server)
  const strokeList = Object.values(strokes).filter(s => (s.serverId || 'public') === currentServer);
  for (const s of strokeList) {
    drawStroke(s);
  }

  // 2. Draw live strokes from other players (Presence) (filtered by server)
  if (room && room.presence) {
    for (const clientId in room.presence) {
      if (clientId === room.clientId) continue;
      const presence = room.presence[clientId];
      if (presence.activeStroke && (presence.activeStroke.serverId || 'public') === currentServer) {
        drawStroke(presence.activeStroke);
      }
    }
  }

  // 3. Draw current local stroke if any
  if (currentStroke) {
    drawStroke(currentStroke);
  }

  ctx.restore();

  // 4. Draw cursors for other players (Reset transform for consistent screen-space size)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (room && room.presence) {
    for (const clientId in room.presence) {
      if (clientId === room.clientId) continue;
      const presence = room.presence[clientId];
      if (presence.cursor) {
        // Project world cursor position back to screen coordinates
        const screenX = (presence.cursor.x - viewOffset.x) * scale;
        const screenY = (presence.cursor.y - viewOffset.y) * scale;
        drawRemoteCursor({x: screenX, y: screenY}, room.peers[clientId]?.username || 'Guest');
      }
    }
  }
}

function drawStroke(s) {
  if (!s.points || s.points.length < 1) return;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.size;
  ctx.beginPath();
  ctx.moveTo(s.points[0].x, s.points[0].y);
  if (s.points.length === 1) {
    // Just a dot
    ctx.lineTo(s.points[0].x + 0.1, s.points[0].y);
  } else {
    for (let i = 1; i < s.points.length; i++) {
      ctx.lineTo(s.points[i].x, s.points[i].y);
    }
  }
  ctx.stroke();
}

function drawRemoteCursor(cursor, name) {
  const screenX = cursor.x;
  const screenY = cursor.y;
  
  // Only draw if on screen
  const rect = canvas.getBoundingClientRect();
  if (screenX < -20 || screenX > rect.width + 20 || screenY < -20 || screenY > rect.height + 20) return;

  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.beginPath();
  ctx.moveTo(screenX, screenY);
  ctx.lineTo(screenX + 10, screenY + 15);
  ctx.lineTo(screenX + 4, screenY + 13);
  ctx.lineTo(screenX, screenY + 20);
  ctx.fill();

  ctx.font = '10px Tahoma';
  ctx.fillText(name, screenX + 12, screenY + 12);
}

function getPointerPos(e, includeTransform = true) {
  const rect = canvas.getBoundingClientRect();
  let clientX, clientY;
  if (e.touches && e.touches[0]) {
    clientX = e.touches[0].clientX;
    clientY = e.touches[0].clientY;
  } else {
    clientX = e.clientX;
    clientY = e.clientY;
  }
  
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  
  if (includeTransform) {
    // World coordinates = (Screen coordinates / Scale) + Offset
    return { 
      x: (x / scale) + viewOffset.x, 
      y: (y / scale) + viewOffset.y 
    };
  }
  return { x, y }; // Raw screen coordinates
}

// Distance from point p to line segment v-w
function distToSegment(p, v, w) {
  const l2 = (v.x - w.x)**2 + (v.y - w.y)**2;
  if (l2 === 0) return Math.sqrt((p.x - v.x)**2 + (p.y - v.y)**2);
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: v.x + t * (w.x - v.x), y: v.y + t * (w.y - v.y) };
  return Math.sqrt((p.x - proj.x)**2 + (p.y - proj.y)**2);
}

function findStrokeAt(pos) {
  const strokeList = Object.values(strokes).filter(s => (s.serverId || 'public') === currentServer);
  // Iterate backwards to find topmost stroke
  for (let i = strokeList.length - 1; i >= 0; i--) {
    const s = strokeList[i];
    const points = s.points;
    const threshold = s.size / 2 + 5; // hit area
    for (let j = 0; j < points.length - 1; j++) {
      if (distToSegment(pos, points[j], points[j+1]) < threshold) {
        return s;
      }
    }
  }
  return null;
}

function startDrawing(e) {
  const rawPos = getPointerPos(e);
  const pos = { x: Math.round(rawPos.x * 10) / 10, y: Math.round(rawPos.y * 10) / 10 };
  const myPeer = room.peers[room.clientId];
  const myUsername = myPeer?.username || 'Guest';
  
  if (currentTool === 'eraser') {
    const hit = findStrokeAt(pos);
    // Check both persistent username AND session clientId for backwards compatibility
    if (hit && (hit.ownerId === myUsername || hit.ownerId === room.clientId)) {
      room.updateRoomState({ strokes: { [hit.id]: null } });
    }
    drawing = true; 
    return;
  }

  drawing = true;
  currentStroke = {
    id: `s-${room.clientId}-${Date.now()}`,
    ownerId: myUsername, // Use username for persistent ownership across rejoins
    serverId: currentServer,
    timestamp: Date.now(),
    color: colorInput.value,
    size: Number(sizeInput.value),
    points: [{x: pos.x, y: pos.y}],
    creator: myUsername
  };
  
  // Share live stroke state
  room.updatePresence({ 
    activeStroke: currentStroke,
    currentServer: currentServer 
  });
  redrawAll();
}

function extendDrawing(e) {
  if (!drawing) return;
  const rawPos = getPointerPos(e);
  const pos = { x: Math.round(rawPos.x * 10) / 10, y: Math.round(rawPos.y * 10) / 10 };

  if (currentTool === 'eraser') {
    const hit = findStrokeAt(pos);
    const myUsername = room.peers[room.clientId]?.username || 'Guest';
    if (hit && (hit.ownerId === myUsername || hit.ownerId === room.clientId)) {
      room.updateRoomState({ strokes: { [hit.id]: null } });
    }
    return;
  }

  if (!currentStroke) return;
  const last = currentStroke.points[currentStroke.points.length - 1];
  const dx = pos.x - last.x;
  const dy = pos.y - last.y;
  if (dx * dx + dy * dy < 4) return;

  currentStroke.points.push(pos);
  
  // Payload Size Safety: Split stroke if it gets too long (points are ~20 bytes each in JSON)
  // 150 points is ~3KB, safely under the 10KB presence limit.
  if (currentStroke.points.length > 150) {
    const segmentToCommit = { ...currentStroke };
    room.updateRoomState({ strokes: { [segmentToCommit.id]: segmentToCommit } });
    
    // Start a new linked segment
    currentStroke = {
      ...currentStroke,
      id: `s-${room.clientId}-${Date.now()}`,
      points: [pos]
    };
  }

  // Keep peers updated with the latest points
  room.updatePresence({ 
    activeStroke: currentStroke,
    currentServer: currentServer 
  });
  redrawAll();
}

function endDrawing() {
  if (!drawing) return;
  drawing = false;
  
  if (currentStroke && currentStroke.points.length >= 1) {
    // Commit permanent stroke to roomState
    room.updateRoomState({
      strokes: {
        [currentStroke.id]: currentStroke
      }
    });
  }
  
  currentStroke = null;
  // Clear live stroke presence
  room.updatePresence({ 
    activeStroke: null,
    currentServer: currentServer 
  });
  redrawAll();
}

function handleMouseMove(e) {
  const pos = getPointerPos(e);
  const rawPos = getPointerPos(e, false);

  // Update status bar coordinates
  coordsEl.textContent = `X:${Math.round(pos.x)} Y:${Math.round(pos.y)}`;
  
  // Broadcast cursor position
  if (room) {
    room.updatePresence({ 
      cursor: pos,
      currentServer: currentServer 
    });
  }

  if (drawing) {
    extendDrawing(e);
  } else if (panning) {
    const dx = rawPos.x - lastPointerPos.x;
    const dy = rawPos.y - lastPointerPos.y;
    // Movement needs to be adjusted by scale to stay 1:1 with mouse
    viewOffset.x -= dx / scale;
    viewOffset.y -= dy / scale;
    lastPointerPos = rawPos;
    redrawAll();
  }

  // Hover name detection (only when not drawing/panning)
  if (!drawing && !panning) {
    const hit = findStrokeAt(pos);
    if (hit) {
      tooltip.style.display = 'block';
      tooltip.style.left = (rawPos.x + 15) + 'px';
      tooltip.style.top = (rawPos.y + 15) + 'px';
      const myUsername = room.peers[room.clientId]?.username || 'Guest';
      const isMine = hit.ownerId === myUsername || hit.ownerId === room.clientId;
      tooltip.textContent = `Drawn by: ${hit.creator}${isMine ? ' (You)' : ''}`;
    } else {
      tooltip.style.display = 'none';
    }
  } else {
    tooltip.style.display = 'none';
  }
}

function pruneOldStrokes() {
  if (!room || !room.roomState || !room.roomState.strokes) return;
  const now = Date.now();
  const expiry = 5 * 60 * 60 * 1000; // 5 hours
  
  // Find all strokes for current server
  const serverStrokes = Object.entries(room.roomState.strokes)
    .filter(([id, s]) => s && (s.serverId || 'public') === currentServer)
    .map(([id, s]) => ({ id, ...s }));

  if (serverStrokes.length === 0) return;

  // Filter those older than 5 hours
  const expiredStrokes = serverStrokes.filter(s => s.timestamp && (now - s.timestamp > expiry));

  if (expiredStrokes.length > 0) {
    // Sort by timestamp (oldest first)
    expiredStrokes.sort((a, b) => a.timestamp - b.timestamp);
    
    // As per request "clear the half canvas in 5 hour"
    // We remove the oldest 50% of the expired strokes
    const countToRemove = Math.max(1, Math.ceil(expiredStrokes.length / 2));
    const updates = {};
    for (let i = 0; i < countToRemove; i++) {
      updates[expiredStrokes[i].id] = null;
    }
    room.updateRoomState({ strokes: updates });
  }
}

function updateRegionCounts() {
  if (!room || !room.presence) return;
  
  const counts = { na: 0, eu: 0, as: 0, sa: 0, af: 0, oc: 0, gl: 0 };
  const presences = Object.values(room.presence);
  
  presences.forEach(p => {
    if (p.currentServer && p.currentServer.startsWith('public:')) {
      const reg = p.currentServer.split(':')[1];
      if (counts[reg] !== undefined) counts[reg]++;
    }
  });

  let maxCount = -1;
  let mostUsed = 'na';
  
  for (const reg in counts) {
    const option = regionSelect.querySelector(`option[value="${reg}"]`);
    if (option) {
      const baseText = option.getAttribute('data-base-text') || option.textContent.split(' (')[0];
      if (!option.getAttribute('data-base-text')) {
        option.setAttribute('data-base-text', baseText);
      }
      option.textContent = `${baseText} (${counts[reg]} players)`;
      
      if (counts[reg] > maxCount) {
        maxCount = counts[reg];
        mostUsed = reg;
      }
    }
  }

  // Visual hint for most used
  for (const option of regionSelect.options) {
    const baseText = option.getAttribute('data-base-text');
    if (option.value === mostUsed && maxCount > 0) {
      option.textContent = `⭐ ${baseText} (${counts[option.value]} - POPULAR)`;
    }
  }
}

async function initRoom() {
  try {
    if (!room) {
      room = new WebsimSocket();
      await room.initialize();
    }
    
    // Ensure presence knows our server immediately
    room.updatePresence({ currentServer: currentServer });

    statusEl.textContent = 'Connected';
    await room.initialize();
    statusEl.textContent = 'Connected';

    const isPrivate = currentServer.startsWith('private:');

    // Handle Ownership and Bans
    if (isPrivate) {
      const owners = room.roomState.owners || {};
      if (!owners[currentServer]) {
        // First person to join this specific private server becomes the owner
        room.updateRoomState({
          owners: { ...owners, [currentServer]: room.clientId }
        });
      }
    }

    room.onmessage = (event) => {
      const data = event.data;
      if (data.type === 'chat') {
        const amIPrivate = currentServer.startsWith('private:');
        let shouldShow = false;

        if (amIPrivate) {
          // Private chat is only for this specific private server
          if (data.serverId === currentServer) shouldShow = true;
        } else {
          // Public chat is global across all public regions
          if (data.isPublic) shouldShow = true;
        }

        if (shouldShow) {
          const msg = document.createElement('div');
          msg.className = 'chat-msg';
          const nameNode = document.createElement('b');
          nameNode.textContent = `${data.username}: `;
          msg.appendChild(nameNode);
          msg.appendChild(document.createTextNode(data.text));
          chatMessages.appendChild(msg);
          chatMessages.scrollTop = chatMessages.scrollHeight;
        }
      } else if (data.type === 'kick' && data.targetId === room.clientId) {
        alert("You have been kicked from the server.");
        window.location.reload();
      }
    };

    const checkBans = (state) => {
      const bans = state.bans?.[currentServer] || {};
      if (bans[room.clientId]) {
        alert("You are banned from this private server.");
        window.location.reload();
      }
    };

    room.subscribePresence(() => {
      const peers = room.peers;
      const count = Object.keys(peers).length;
      peersEl.textContent = `Peers: ${count}`;
      
      updateRegionCounts();

      const serverOwnerId = room.roomState.owners?.[currentServer];
      const amIOwner = room.clientId === serverOwnerId;
      
      // Update Player List (Admin)
      playerList.innerHTML = '';
      Object.keys(peers).forEach(id => {
        const p = peers[id];
        // Only show players in the same "virtual" server
        const pPresence = room.presence[id];
        // Note: Simple filter to check if player is in the same server
        // In a real app we'd filter more strictly but this matches current logic
        
        const item = document.createElement('div');
        item.className = 'player-item';
        item.innerHTML = `<span>${p.username}${id === room.clientId ? ' (You)' : ''}${id === serverOwnerId ? ' ⭐' : ''}</span>`;
        
        // Only show kick/ban buttons if I am the owner and it's a private server
        if (isPrivate && amIOwner && id !== room.clientId) {
          const actionGroup = document.createElement('div');
          actionGroup.style.display = 'flex';
          actionGroup.style.gap = '2px';

          const kickBtn = document.createElement('button');
          kickBtn.className = 'btn-kick';
          kickBtn.textContent = 'Kick';
          kickBtn.onclick = () => {
            if (confirm(`Kick ${p.username}?`)) {
              room.send({ type: 'kick', targetId: id });
            }
          };

          const banBtn = document.createElement('button');
          banBtn.className = 'btn-kick'; // reuse styling
          banBtn.style.backgroundColor = '#000';
          banBtn.textContent = 'Ban';
          banBtn.onclick = () => {
            if (confirm(`Ban ${p.username} permanently from this server?`)) {
              const currentBans = room.roomState.bans || {};
              const serverBans = currentBans[currentServer] || {};
              room.updateRoomState({
                bans: {
                  ...currentBans,
                  [currentServer]: { ...serverBans, [id]: true }
                }
              });
              room.send({ type: 'kick', targetId: id });
            }
          };

          actionGroup.appendChild(kickBtn);
          actionGroup.appendChild(banBtn);
          item.appendChild(actionGroup);
        }
        playerList.appendChild(item);
      });

      redrawAll();
    });

    room.subscribeRoomState((state) => {
      if (isPrivate) checkBans(state);
      if (state.strokes) {
        // Handle deletions and updates
        const nextStrokes = {};
        for (const id in state.strokes) {
          if (state.strokes[id] !== null) {
            nextStrokes[id] = state.strokes[id];
          }
        }
        strokes = nextStrokes;
        redrawAll();
      } else {
        strokes = {};
        redrawAll();
      }
    });

    // Run pruning immediately and then every 5 minutes
    pruneOldStrokes();
    setInterval(pruneOldStrokes, 5 * 60 * 1000);

  } catch (err) {
    statusEl.textContent = 'Connection Error';
    console.error(err);
  }
}

function setupInput() {
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('pointerdown', (e) => {
    if (e.isPrimary === false) return;
    canvas.setPointerCapture(e.pointerId);
    // 0: Left, 1: Middle, 2: Right
    if (e.button === 1 || e.button === 2 || currentTool === 'pan') {
      panning = true;
      lastPointerPos = getPointerPos(e, false);
    } else if (e.button === 0) {
      startDrawing(e);
    }
  });

  canvas.addEventListener('pointermove', handleMouseMove);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    // Record world position under cursor before scaling
    const worldX = (mouseX / scale) + viewOffset.x;
    const worldY = (mouseY / scale) + viewOffset.y;

    const delta = -e.deltaY;
    const zoomFactor = 1.1;
    
    if (delta > 0) scale *= zoomFactor;
    else scale /= zoomFactor;

    scale = Math.min(Math.max(MIN_SCALE, scale), MAX_SCALE);

    // Adjust offset to keep the world position under the mouse static
    viewOffset.x = worldX - (mouseX / scale);
    viewOffset.y = worldY - (mouseY / scale);

    redrawAll();
  }, { passive: false });

  canvas.addEventListener('pointerup', (e) => {
    canvas.releasePointerCapture(e.pointerId);
    endDrawing();
    panning = false;
  });

  clearBtn.addEventListener('click', () => {
    // Only owner can clear
    const serverOwnerId = room.roomState.owners?.[currentServer];
    if (room.clientId !== serverOwnerId) {
      alert("Only the server owner can clear the canvas.");
      return;
    }

    if (confirm("Clear the entire canvas for everyone in this server?")) {
      const updates = {};
      Object.keys(strokes).forEach(id => {
        if (strokes[id].serverId === currentServer) {
          updates[id] = null;
        }
      });
      room.updateRoomState({ strokes: updates });
    }
  });

  createPrivateBtn.addEventListener('click', () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    serverNameInput.value = code;
    // Add a little visual feedback
    serverNameInput.style.backgroundColor = '#e1f5fe';
    setTimeout(() => serverNameInput.style.backgroundColor = '#fff', 500);
  });

  brushToolBtn.addEventListener('click', () => setTool('brush'));
  eraserToolBtn.addEventListener('click', () => setTool('eraser'));
  panToolBtn.addEventListener('click', () => setTool('pan'));

  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    scale = Math.min(MAX_SCALE, scale * 1.5);
    redrawAll();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    scale = Math.max(MIN_SCALE, scale / 1.5);
    redrawAll();
  });
  document.getElementById('btn-zoom-reset').addEventListener('click', () => {
    scale = 1.0;
    redrawAll();
  });

  rulesBtn.addEventListener('click', () => {
    rulesModal.classList.remove('hidden');
  });
  controlsBtn.addEventListener('click', () => {
    controlsModal.classList.remove('hidden');
  });
  musicMenuBtn.addEventListener('click', () => {
    musicModal.classList.remove('hidden');
  });

  musicSelectSetup.addEventListener('change', (e) => {
    playTrack(e.target.value);
    syncMusicInputs(e.target.value, currentVolume);
  });
  volumeSliderSetup.addEventListener('input', (e) => {
    updateVolume(e.target.value);
    syncMusicInputs(currentTrackKey, e.target.value);
  });
  musicSelectMain.addEventListener('change', (e) => {
    playTrack(e.target.value);
    syncMusicInputs(e.target.value, currentVolume);
  });
  volumeSliderMain.addEventListener('input', (e) => {
    updateVolume(e.target.value);
    syncMusicInputs(currentTrackKey, e.target.value);
  });

  chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && chatInput.value.trim()) {
      const isPrivate = currentServer.startsWith('private:');
      room.send({
        type: 'chat',
        username: room.peers[room.clientId].username,
        text: chatInput.value.trim(),
        serverId: currentServer,
        isPublic: !isPrivate
      });
      chatInput.value = '';
    }
  });

  const closeModal = () => {
    rulesModal.classList.add('hidden');
    controlsModal.classList.add('hidden');
    musicModal.classList.add('hidden');
    setupModal.classList.add('hidden');
  };

  document.querySelectorAll('.btn-close-modal').forEach(btn => {
    btn.addEventListener('click', closeModal);
  });

  serverMenuBtn.addEventListener('click', () => {
    setupModal.classList.remove('hidden');
    resumeSetupBtn.classList.remove('hidden');
    updateRegionCounts();
  });

  resumeSetupBtn.addEventListener('click', closeModal);

  function setTool(tool) {
    currentTool = tool;
    [brushToolBtn, eraserToolBtn, panToolBtn].forEach(b => b.classList.remove('active'));
    document.getElementById(`tool-${tool}`).classList.add('active');
    canvas.style.cursor = tool === 'pan' ? 'grab' : 'crosshair';
  }
}

(async function init() {
  setupInput();

  // Classic MS Paint Colors
  const colors = [
    "#000000", "#808080", "#800000", "#808000", "#008000", "#008080", "#000080", "#800080", "#808040", "#004040", "#0080FF", "#004080", "#4000FF", "#804000",
    "#FFFFFF", "#C0C0C0", "#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF", "#FFFF80", "#00FF80", "#80FFFF", "#8080FF", "#FF0080", "#FF8040"
  ];

  colors.forEach(color => {
    const div = document.createElement('div');
    div.className = 'palette-color';
    div.style.backgroundColor = color;
    div.title = color;
    div.onclick = () => {
      colorInput.value = color;
    };
    paletteEl.appendChild(div);
  });
  
  connectBtn.addEventListener('click', async () => {
    const region = regionSelect.value;
    const serverName = serverNameInput.value.trim().toLowerCase();
    
    // Logic: Public servers are isolated by region. Private servers ignore region for drawing.
    if (serverName) {
      currentServer = `private:${serverName}`;
    } else {
      currentServer = `public:${region}`;
    }
    
    connectBtn.disabled = true;
    connectBtn.textContent = 'Connecting...';
    
    await initRoom();
    
    // If we were already in a room, we just updated the currentServer 
    // and the presence subscribe will handle the rest.
    room.updatePresence({ currentServer: currentServer });

    // Update Window Title to show current server and region
    const regionLabel = regionSelect.options[regionSelect.selectedIndex].text.split(' (')[0];
    document.querySelector('.title-bar-text').textContent = `🎨 SharePaint - ${regionLabel.toUpperCase()} / ${ (serverName || 'public').toUpperCase() }`;
    
    // Show/Hide features based on server type
    const isPrivate = serverName !== '';
    if (isPrivate) {
      clearBtn.classList.remove('hidden');
    } else {
      clearBtn.classList.add('hidden');
    }
    
    // Show initial panels and menu toggles
    rightPanel.classList.remove('hidden');
    chatPanel.classList.remove('hidden');
    adminPanel.classList.remove('hidden');
    chatToggleBtn.classList.remove('hidden');
    playersToggleBtn.classList.remove('hidden');
    
    setupModal.classList.add('hidden');
  });

  function updateRightPanelContainer() {
    const isChatVisible = !chatPanel.classList.contains('hidden');
    const isPlayersVisible = !adminPanel.classList.contains('hidden');
    
    if (!isChatVisible && !isPlayersVisible) {
      rightPanel.classList.add('hidden');
    } else {
      rightPanel.classList.remove('hidden');
    }
    resizeCanvas();
  }

  closeChatBtn.addEventListener('click', () => {
    chatPanel.classList.add('hidden');
    updateRightPanelContainer();
  });

  closePlayersBtn.addEventListener('click', () => {
    adminPanel.classList.add('hidden');
    updateRightPanelContainer();
  });

  chatToggleBtn.addEventListener('click', () => {
    chatPanel.classList.toggle('hidden');
    updateRightPanelContainer();
  });

  playersToggleBtn.addEventListener('click', () => {
    adminPanel.classList.toggle('hidden');
    updateRightPanelContainer();
  });
})();