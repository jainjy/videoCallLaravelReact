import React, { useState } from "react";

export default function Home({ onJoin }) {
  const [joinId, setJoinId] = useState("");

  const createRoom = () => {
    const id = crypto.randomUUID().slice(0, 6);
    onJoin(id);
  };

  const joinRoom = () => {
    if (!joinId.trim()) return alert("Entrez un Room ID");
    onJoin(joinId.trim());
  };

  return (
    <div style={{ padding: 30 }}>
      <h1>Bienvenue 🎥</h1>
      <button onClick={createRoom} style={{ marginRight: 10 }}>
        ➕ Créer une room
      </button>
      <input
        placeholder="Entrer Room ID"
        value={joinId}
        onChange={(e) => setJoinId(e.target.value)}
      />
      <button onClick={joinRoom}>🔗 Rejoindre</button>
    </div>
  );
}
