import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import './VideoCall.css';

const VideoCall = () => {
  const [roomId, setRoomId] = useState('');
  const [userName, setUserName] = useState('');
  const [isInCall, setIsInCall] = useState(false);
  const [remoteUsers, setRemoteUsers] = useState(new Map());
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);

  const socketRef = useRef();
  const localVideoRef = useRef();
  const peerConnections = useRef({});
  const localStreamRef = useRef();

  const servers = {
    iceServers: [
      {
        urls: [
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
        ],
      },
    ],
  };

  useEffect(() => {
    socketRef.current = io('http://localhost:3001');
    
    socketRef.current.on('connect', () => {
      console.log('✅ Connecté au serveur:', socketRef.current.id);
    });

    socketRef.current.on('user-connected', (data) => {
      console.log('👤 Nouvel utilisateur connecté:', data);
      setRemoteUsers(prev => {
        const newUsers = new Map(prev);
        newUsers.set(data.userId, {
          userName: data.userName,
          stream: null
        });
        return newUsers;
      });
      
      // Initier l'appel vers le nouvel utilisateur
      setTimeout(() => callUser(data.userId), 1000);
    });

    socketRef.current.on('offer', handleReceiveCall);
    socketRef.current.on('answer', handleAnswer);
    socketRef.current.on('ice-candidate', handleNewICECandidateMsg);
    
    socketRef.current.on('user-disconnected', (userId) => {
      console.log('❌ Utilisateur déconnecté:', userId);
      
      if (peerConnections.current[userId]) {
        peerConnections.current[userId].close();
        delete peerConnections.current[userId];
      }
      
      setRemoteUsers(prev => {
        const newUsers = new Map(prev);
        newUsers.delete(userId);
        return newUsers;
      });
    });

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, []);

  // Assure la prévisualisation locale après le rendu du composant
  useEffect(() => {
    if (isInCall && localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch((error) => {
        console.error('❌ Erreur lors du démarrage de la vidéo locale après montage:', error);
      });
    }
  }, [isInCall]);

  const startLocalVideo = async () => {
    try {
      console.log('📹 Démarrage de la vidéo locale...');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true
      });
      
      localStreamRef.current = stream;
      
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        try {
          await localVideoRef.current.play();
          console.log('✅ Vidéo locale démarrée avec succès');
        } catch (error) {
          console.error('❌ Erreur lors du démarrage de la vidéo:', error);
        }
      }
      
      return stream;
    } catch (error) {
      console.error('❌ Erreur accès média:', error);
      alert('Impossible d\'accéder à la caméra/micro. Vérifiez les permissions.');
    }
  };

  const joinRoom = async () => {
    if (!roomId.trim() || !userName.trim()) {
      alert('Veuillez remplir tous les champs');
      return;
    }

    try {
      await startLocalVideo();
      setIsInCall(true);
      
      socketRef.current.emit('join-room', {
        roomId: roomId.trim(),
        userId: socketRef.current.id,
        userName: userName.trim()
      });
      
      console.log(`🚪 Rejoint la room: ${roomId}`);
    } catch (error) {
      console.error('❌ Erreur rejoindre room:', error);
    }
  };

  const createPeerConnection = (userId) => {
    console.log('🔗 Création de la connexion peer pour:', userId);
    
    const peerConnection = new RTCPeerConnection(servers);
    
    // Ajouter le stream local
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        console.log('➕ Ajout du track local:', track.kind);
        peerConnection.addTrack(track, localStreamRef.current);
      });
    }

    // Recevoir le stream distant
    peerConnection.ontrack = (event) => {
      console.log('📺 Stream distant reçu pour:', userId, event.streams[0]);
      
      setRemoteUsers(prev => {
        const newUsers = new Map(prev);
        const existingUser = newUsers.get(userId) || {};
        newUsers.set(userId, {
          ...existingUser,
          stream: event.streams[0]
        });
        return newUsers;
      });
    };

    // Gérer les candidats ICE
    peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        console.log('🧊 Envoi ICE candidate à:', userId);
        socketRef.current.emit('ice-candidate', {
          target: userId,
          candidate: event.candidate
        });
      }
    };

    // États de connexion
    peerConnection.onconnectionstatechange = () => {
      console.log('🔄 État connexion avec', userId, ':', peerConnection.connectionState);
    };

    peerConnection.oniceconnectionstatechange = () => {
      console.log('🧊 État ICE avec', userId, ':', peerConnection.iceConnectionState);
    };

    peerConnections.current[userId] = peerConnection;
    return peerConnection;
  };

  const callUser = async (userId) => {
    console.log('📞 Initiation de l\'appel vers:', userId);
    
    const peerConnection = createPeerConnection(userId);

    try {
      const offer = await peerConnection.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });
      
      await peerConnection.setLocalDescription(offer);
      
      socketRef.current.emit('offer', {
        target: userId,
        sdp: offer
      });
      
      console.log('📤 Offer envoyée à:', userId);
    } catch (error) {
      console.error('❌ Erreur création offer:', error);
    }
  };

  const handleReceiveCall = async (data) => {
    console.log('📞 Réception de l\'appel de:', data.sender);
    
    const peerConnection = createPeerConnection(data.sender);

    try {
      await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
      
      const answer = await peerConnection.createAnswer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      });
      
      await peerConnection.setLocalDescription(answer);
      
      socketRef.current.emit('answer', {
        target: data.sender,
        sdp: answer
      });
      
      console.log('📥 Answer envoyée à:', data.sender);
    } catch (error) {
      console.error('❌ Erreur gestion appel reçu:', error);
    }
  };

  const handleAnswer = async (data) => {
    console.log('📥 Réception de la réponse de:', data.sender);
    const peerConnection = peerConnections.current[data.sender];
    
    if (peerConnection) {
      try {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
        console.log('✅ Remote description définie pour:', data.sender);
      } catch (error) {
        console.error('❌ Erreur set remote description:', error);
      }
    }
  };

  const handleNewICECandidateMsg = async (data) => {
    const peerConnection = peerConnections.current[data.sender];
    
    if (peerConnection && data.candidate) {
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
        console.log('✅ ICE candidate ajouté pour:', data.sender);
      } catch (error) {
        console.error('❌ Erreur ajout ICE candidate:', error);
      }
    }
  };

  const toggleVideo = () => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !isVideoEnabled;
        setIsVideoEnabled(!isVideoEnabled);
      }
    }
  };

  const toggleAudio = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !isAudioEnabled;
        setIsAudioEnabled(!isAudioEnabled);
      }
    }
  };

  const leaveRoom = () => {
    // Fermer toutes les connexions
    Object.values(peerConnections.current).forEach(pc => {
      pc.close();
    });
    peerConnections.current = {};

    // Arrêter le stream local
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        track.stop();
      });
      localStreamRef.current = null;
    }

    // Réinitialiser les états
    setRemoteUsers(new Map());
    setIsInCall(false);
    setRoomId('');
    setIsVideoEnabled(true);
    setIsAudioEnabled(true);
    
    // Reconnecter le socket
    if (socketRef.current) {
      socketRef.current.disconnect();
      socketRef.current = io('http://localhost:3001');
    }
  };

  if (!isInCall) {
    return (
      <div className="join-container">
        <div className="join-form">
          <h1>📹 Appel Vidéo WebRTC</h1>
          <div className="form-group">
            <input
              type="text"
              placeholder="Votre nom"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              maxLength={20}
            />
          </div>
          <div className="form-group">
            <input
              type="text"
              placeholder="ID de la room (ex: room123)"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              maxLength={50}
            />
          </div>
          <button 
            onClick={joinRoom}
            disabled={!roomId.trim() || !userName.trim()}
          >
            🚀 Rejoindre l'appel
          </button>
          <p className="info-text">
            💡 Conseil : Ouvrez un autre onglet avec le même ID de room pour tester !
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="video-container">
      <div className="videos-grid">
        {/* Vidéo locale */}
        <div className="video-wrapper local-video-wrapper">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="video-element local-video"
            style={{ transform: 'scaleX(-1)' }} // Pour afficher en miroir
          />
          <div className="video-label">
            <span className="user-name">👤 {userName} (Vous)</span>
            <div className="status-indicators">
              {!isVideoEnabled && <span className="status-icon">📷</span>}
              {!isAudioEnabled && <span className="status-icon">🔇</span>}
            </div>
          </div>
        </div>
        
        {/* Vidéos distantes */}
        {Array.from(remoteUsers.entries()).map(([userId, user]) => (
          <RemoteVideo
            key={userId}
            userId={userId}
            userName={user.userName}
            stream={user.stream}
          />
        ))}
      </div>
      
      <div className="controls">
        <button 
          onClick={toggleVideo}
          className={`control-btn ${!isVideoEnabled ? 'disabled' : ''}`}
          title={isVideoEnabled ? 'Désactiver la vidéo' : 'Activer la vidéo'}
        >
          {isVideoEnabled ? '📹' : '📷'}
        </button>
        
        <button 
          onClick={toggleAudio}
          className={`control-btn ${!isAudioEnabled ? 'disabled' : ''}`}
          title={isAudioEnabled ? 'Désactiver le micro' : 'Activer le micro'}
        >
          {isAudioEnabled ? '🎤' : '🔇'}
        </button>
        
        <button 
          onClick={leaveRoom} 
          className="control-btn leave-btn"
          title="Quitter l'appel"
        >
          📞
        </button>
      </div>
      
      <div className="room-info">
        📍 Room: <strong>{roomId}</strong> | 
        👥 Participants: <strong>{remoteUsers.size + 1}</strong>
      </div>
    </div>
  );
};

const RemoteVideo = ({ userId, userName, stream }) => {
  const remoteVideoRef = useRef();
  const [isStreamActive, setIsStreamActive] = useState(false);

  useEffect(() => {
    if (remoteVideoRef.current && stream) {
      console.log('🎬 Configuration du stream distant pour:', userId);
      remoteVideoRef.current.srcObject = stream;
      
      remoteVideoRef.current.onloadedmetadata = () => {
        remoteVideoRef.current.play()
          .then(() => {
            console.log('▶️ Lecture vidéo distante démarrée pour:', userId);
            setIsStreamActive(true);
          })
          .catch((error) => {
            console.error('❌ Erreur lecture vidéo distante:', error);
          });
      };

      // Écouter les événements du stream
      stream.onactive = () => {
        console.log('✅ Stream distant actif pour:', userId);
        setIsStreamActive(true);
      };

      stream.oninactive = () => {
        console.log('⏸️ Stream distant inactif pour:', userId);
        setIsStreamActive(false);
      };
    }
  }, [stream, userId]);

  return (
    <div className="video-wrapper remote-video-wrapper">
      {stream ? (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="video-element remote-video"
        />
      ) : (
        <div className="video-placeholder">
          <div className="loading">
            <span>🔄</span>
            <p>Connexion en cours...</p>
          </div>
        </div>
      )}
      
      <div className="video-label">
        <span className="user-name">
          👤 {userName || `Utilisateur ${userId?.slice(0, 6)}`}
        </span>
        {!isStreamActive && stream && (
          <span className="status-icon">⏸️</span>
        )}
      </div>
    </div>
  );
};
export default VideoCall;