import { useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';

const STUN_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

export const useWebRTC = (roomId, userId, userName) => {
  const [socket, setSocket] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState(new Map());
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const [connectedUsers, setConnectedUsers] = useState([]);
  const [isConnecting, setIsConnecting] = useState(false);

  const peerConnections = useRef(new Map());
  const localVideoRef = useRef(null);

  // Initialisation du socket
  useEffect(() => {
    const newSocket = io('http://localhost:3001');
    setSocket(newSocket);

    return () => newSocket.close();
  }, []);

  // Configuration des événements socket
  useEffect(() => {
    if (!socket) return;

    socket.on('user-joined', handleUserJoined);
    socket.on('room-users', handleRoomUsers);
    socket.on('offer', handleOffer);
    socket.on('answer', handleAnswer);
    socket.on('ice-candidate', handleIceCandidate);
    socket.on('user-left', handleUserLeft);
    socket.on('user-video-toggle', handleRemoteVideoToggle);
    socket.on('user-audio-toggle', handleRemoteAudioToggle);

    return () => {
      socket.off('user-joined');
      socket.off('room-users');
      socket.off('offer');
      socket.off('answer');
      socket.off('ice-candidate');
      socket.off('user-left');
      socket.off('user-video-toggle');
      socket.off('user-audio-toggle');
    };
  }, [socket]);

  // Gestion des médias locaux
  useEffect(() => {
    const getLocalStream = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true
        });
        setLocalStream(stream);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      } catch (error) {
        console.error('Erreur accès caméra/micro:', error);
      }
    };

    getLocalStream();
  }, []);

  // Rejoindre la room
  const joinRoom = () => {
    if (socket && localStream) {
      setIsConnecting(true);
      socket.emit('join-room', { roomId, userId, userName });
    }
  };

  // Créer une connexion peer
  const createPeerConnection = (remoteUserId) => {
    const pc = new RTCPeerConnection(STUN_SERVERS);

    // Ajouter le stream local
    localStream.getTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });

    // Gérer le stream distant
    pc.ontrack = (event) => {
      setRemoteStreams(prev => {
        const newStreams = new Map(prev);
        newStreams.set(remoteUserId, event.streams[0]);
        return newStreams;
      });
    };

    // Gérer les candidats ICE
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('ice-candidate', {
          candidate: event.candidate,
          to: remoteUserId
        });
      }
    };

    peerConnections.current.set(remoteUserId, pc);
    return pc;
  };

  // Handlers des événements socket
  const handleUserJoined = async ({ userId: remoteUserId }) => {
    setIsConnecting(false);
    const pc = createPeerConnection(remoteUserId);
    
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('offer', { offer, to: remoteUserId });
    } catch (error) {
      console.error('Erreur création offer:', error);
    }
  };

  const handleRoomUsers = (users) => {
    setConnectedUsers(users);
    setIsConnecting(false);
  };

  const handleOffer = async ({ offer, from }) => {
    const pc = createPeerConnection(from);
    
    try {
      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('answer', { answer, to: from });
    } catch (error) {
      console.error('Erreur gestion offer:', error);
    }
  };

  const handleAnswer = async ({ answer, from }) => {
    const pc = peerConnections.current.get(from);
    if (pc) {
      try {
        await pc.setRemoteDescription(answer);
      } catch (error) {
        console.error('Erreur gestion answer:', error);
      }
    }
  };

  const handleIceCandidate = async ({ candidate, from }) => {
    const pc = peerConnections.current.get(from);
    if (pc) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        console.error('Erreur ajout ICE candidate:', error);
      }
    }
  };

  const handleUserLeft = ({ userId: remoteUserId }) => {
    const pc = peerConnections.current.get(remoteUserId);
    if (pc) {
      pc.close();
      peerConnections.current.delete(remoteUserId);
    }
    
    setRemoteStreams(prev => {
      const newStreams = new Map(prev);
      newStreams.delete(remoteUserId);
      return newStreams;
    });
  };

  const handleRemoteVideoToggle = ({ userId, isEnabled }) => {
    // Mettre à jour l'état des utilisateurs connectés
    setConnectedUsers(prev => 
      prev.map(user => 
        user.userId === userId 
          ? { ...user, videoEnabled: isEnabled }
          : user
      )
    );
  };

  const handleRemoteAudioToggle = ({ userId, isEnabled }) => {
    setConnectedUsers(prev => 
      prev.map(user => 
        user.userId === userId 
          ? { ...user, audioEnabled: isEnabled }
          : user
      )
    );
  };

  // Contrôles vidéo/audio
  const toggleVideo = () => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !isVideoEnabled;
        setIsVideoEnabled(!isVideoEnabled);
        socket.emit('toggle-video', { 
          isEnabled: !isVideoEnabled, 
          roomId 
        });
      }
    }
  };

  const toggleAudio = () => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !isAudioEnabled;
        setIsAudioEnabled(!isAudioEnabled);
        socket.emit('toggle-audio', { 
          isEnabled: !isAudioEnabled, 
          roomId 
        });
      }
    }
  };

  const endCall = () => {
    // Fermer toutes les connexions
    peerConnections.current.forEach(pc => pc.close());
    peerConnections.current.clear();
    
    // Arrêter le stream local
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
    }
    
    // Déconnecter le socket
    if (socket) {
      socket.disconnect();
    }
    
    // Réinitialiser les états
    setRemoteStreams(new Map());
    setConnectedUsers([]);
  };

  return {
    localStream,
    remoteStreams,
    isVideoEnabled,
    isAudioEnabled,
    connectedUsers,
    isConnecting,
    localVideoRef,
    joinRoom,
    toggleVideo,
    toggleAudio,
    endCall
  };
};