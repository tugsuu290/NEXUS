
const peer = new Peer();

let roomId = null;
let myName = "Guest";
let isHost = false;
let hostConnection = null;
let members = new Map();
let localStream = null;
let activeCalls = new Map();
let pendingCalls = [];
let muted = false;

const $ = id => document.getElementById(id);

function notify(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2500);
}

function error(message) {
  $("entryError").textContent = message;
}

function showChat() {
  $("entryScreen").classList.add("hidden");
  $("chatScreen").classList.remove("hidden");

  $("myUsername").textContent = myName;
  $("myAvatar").textContent = myName[0].toUpperCase();

  $("roomName").textContent = "NEXUS room";
  $("chatRoomTitle").textContent = "# NEXUS room";
}

function addMessage(data) {
  const welcome = $("messages").querySelector(".welcome");
  if (welcome) welcome.remove();

  const article = document.createElement("div");
  article.className = "message";

  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = data.name[0].toUpperCase();

  const content = document.createElement("div");
  content.className = "message-content";

  const header = document.createElement("div");
  header.className = "message-header";

  const name = document.createElement("strong");
  name.textContent = data.name;

  const time = document.createElement("time");
  time.textContent = new Date(data.time).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  const message = document.createElement("div");
  message.className = "message-text";
  message.textContent = data.text;

  header.append(name, time);
  content.append(header, message);
  article.append(avatar, content);

  $("messages").appendChild(article);
  $("messages").scrollTop = $("messages").scrollHeight;
}

function updateMembers() {
  $("memberList").innerHTML = "";

  $("memberCount").textContent = members.size;

  members.forEach(member => {
    const item = document.createElement("div");
    item.className = "member";

    const avatar = document.createElement("div");
    avatar.className = "member-avatar";
    avatar.textContent = member.name[0].toUpperCase();

    const name = document.createElement("span");
    name.textContent = member.name;

    item.append(avatar, name);
    $("memberList").appendChild(item);
  });
}

// HOST FUNCTIONS

function broadcast(data) {
  members.forEach((member, id) => {
    if (id === peer.id) return;

    const connection = member.connection;

    if (connection && connection.open) {
      connection.send(data);
    }
  });
}

function updateRoster() {
  const roster = [...members.values()].map(member => ({
    id: member.id,
    name: member.name
  }));

  broadcast({
    type: "roster",
    members: roster
  });

  updateMembers();
}

function createHostRoom() {
  isHost = true;

  members.set(peer.id, {
    id: peer.id,
    name: myName
  });

  roomId = peer.id;

  showChat();
 $("roomName").textContent = "NEXUS room";
 $("chatRoomTitle").textContent = "# NEXUS room";
  updateMembers();

  history.replaceState({}, "", "?room=" + roomId);

  notify("Your room is ready!");

  peer.on("connection", connection => {
    connection.on("data", data => {
      if (data.type === "hello") {
        members.set(connection.peer, {
          id: connection.peer,
          name: data.name,
          connection
        });

        updateRoster();

        connection.send({
          type: "roster",
          members: [...members.values()].map(m => ({
            id: m.id,
            name: m.name
          }))
        });
      }

      if (data.type === "chat") {
        publishMessage(data.text, connection.peer);
      }
    });

    connection.on("close", () => {
      members.delete(connection.peer);
      updateRoster();
    });
  });
}

function publishMessage(text, senderId = peer.id) {
  const sender = members.get(senderId);
  const message = {
    name: sender ? sender.name : myName,
    text,
    time: new Date().toISOString()
  };

  addMessage(message);

  broadcast({
    type: "chat",
    message
  });
}

// CREATE ROOM

$("createRoom").onclick = () => {
  myName = $("username").value.trim() || "Guest";

  if (!peer.open) {
    error("Connecting. Please wait...");
    return;
  }

  if (roomId) return;

  createHostRoom();
};

// JOIN ROOM

$("joinRoom").onclick = () => {
  myName = $("username").value.trim() || "Guest";

  const code = $("roomInput").value.trim();

  if (!code) {
    error("Enter an invite code.");
    return;
  }

  if (!peer.open) {
    error("Connecting. Please wait...");
    return;
  }

  roomId = code;
  isHost = false;

  hostConnection = peer.connect(roomId, {
    reliable: true
  });

  hostConnection.on("open", () => {
    showChat();

    hostConnection.send({
      type: "hello",
      name: myName
    });

    notify("Joined the room!");
  });

  hostConnection.on("data", data => {
    if (data.type === "roster") {
      members.clear();

      data.members.forEach(member => {
        members.set(member.id, member);
      });

      updateMembers();
    }

    if (data.type === "chat") {
      addMessage(data.message);
    }
  });

  hostConnection.on("error", () => {
    error("Unable to connect to this room.");
  });

  hostConnection.on("close", () => {
    notify("Room connection closed.");
  });
};

// AUTOMATIC INVITE LINK

peer.on("open", id => {
  const invite = new URLSearchParams(location.search).get("room");

  if (invite) {
    $("roomInput").value = invite;
  }
});

// CHAT MESSAGES

$("messageForm").onsubmit = event => {
  event.preventDefault();

  const input = $("messageInput");
  const text = input.value.trim();

  if (!text || !roomId) return;

  if (isHost) {
    publishMessage(text);
  } else if (hostConnection?.open) {
    hostConnection.send({
      type: "chat",
      text
    });
  }

  input.value = "";
};

// INVITE FRIENDS

$("inviteButton").onclick = async () => {
  if (!roomId) return;

  const link = location.origin + location.pathname +
    "?room=" + encodeURIComponent(roomId);

  try {
    await navigator.clipboard.writeText(link);
    notify("Invite link copied!");
  } catch {
    prompt("Copy your invite link:", link);
  }
};

// VOICE CALLS

function setupCall(call) {
  call.on("stream", stream => {
    let audio = document.getElementById("audio-" + call.peer);

    if (!audio) {
      audio = document.createElement("audio");
      audio.id = "audio-" + call.peer;
      audio.autoplay = true;
      document.body.appendChild(audio);
    }

    audio.srcObject = stream;
    audio.play().catch(() => {});
  });

  call.on("close", () => {
    activeCalls.delete(call.peer);
    const audio = document.getElementById("audio-" + call.peer);
    if (audio) audio.remove();
  });

  call.on("error", () => {
    activeCalls.delete(call.peer);
  });
}

peer.on("call", call => {
  if (!localStream) {
    pendingCalls.push(call);
    notify("Someone is calling. Join the voice call.");
    return;
  }

  call.answer(localStream);
  activeCalls.set(call.peer, call);
  setupCall(call);
});

async function startCall() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false
    });

    $("callPanel").classList.remove("hidden");
    $("callStatus").textContent = "Voice connected";

    // Answer incoming calls waiting for microphone permission.
    pendingCalls.forEach(call => {
      call.answer(localStream);
      activeCalls.set(call.peer, call);
      setupCall(call);
    });

    pendingCalls = [];

    // Connect directly to each room participant.
    for (const id of members.keys()) {
      if (id === peer.id) continue;
      if (activeCalls.has(id)) continue;

      if (peer.id.localeCompare(id) < 0) {
        const call = peer.call(id, localStream);

        if (call) {
          activeCalls.set(id, call);
          setupCall(call);
        }
      }
    }

    $("callButton").disabled = true;
    notify("Microphone enabled.");
  } catch (err) {
    notify("Please allow microphone access.");
  }
}

$("callButton").onclick = startCall;

$("muteButton").onclick = () => {
  if (!localStream) return;

  muted = !muted;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = !muted;
  });

  $("muteButton").textContent = muted ? "Unmute" : "Mute";
};

function stopCall() {
  activeCalls.forEach(call => call.close());
  activeCalls.clear();

  pendingCalls.forEach(call => call.close());
  pendingCalls = [];

  document.querySelectorAll("audio[id^='audio-']").forEach(audio => {
    audio.remove();
  });

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
  }

  localStream = null;
  muted = false;

  $("callPanel").classList.add("hidden");
  $("callButton").disabled = false;
  $("muteButton").textContent = "Mute";
}

$("leaveCall").onclick = stopCall;

// LEAVE ROOM

$("leaveRoom").onclick = () => {
  stopCall();
  location.href = location.pathname;
};

window.addEventListener("beforeunload", stopCall);

peer.on("error", err => {
  console.error(err);
  notify("Connection error: " + err.type);
});
