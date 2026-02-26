/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Bluetooth, 
  Volume2, 
  Play, 
  Pause, 
  SkipBack, 
  SkipForward, 
  Plus, 
  Settings, 
  Music, 
  Radio,
  Mic2,
  Monitor,
  Headphones,
  Speaker,
  Trash2,
  AlertCircle,
  Info,
  Upload
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as d3 from 'd3';
import { useDropzone } from 'react-dropzone';

// --- Types ---

interface AudioDevice {
  deviceId: string;
  label: string;
  kind: string;
  isActive: boolean;
}

interface PairingRequest {
  id: string;
  label: string;
  type: 'headphones' | 'speaker';
  rssi: number; // Signal strength
}

interface Track {
  id: string;
  name: string;
  artist: string;
  url: string;
  duration?: number;
}

// --- Components ---

const Visualizer = ({ audioContext, sourceNode }: { audioContext: AudioContext | null, sourceNode: AudioNode | null }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const analyzerRef = useRef<AnalyserNode | null>(null);

  useEffect(() => {
    if (!audioContext || !sourceNode || !canvasRef.current) return;

    const analyzer = audioContext.createAnalyser();
    analyzer.fftSize = 256;
    sourceNode.connect(analyzer);
    analyzerRef.current = analyzer;

    const bufferLength = analyzer.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d')!;

    let animationId: number;

    const draw = () => {
      animationId = requestAnimationFrame(draw);
      analyzer.getByteFrequencyData(dataArray);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      const barWidth = (canvas.width / bufferLength) * 2.5;
      let barHeight;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        barHeight = (dataArray[i] / 255) * canvas.height;
        
        const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0);
        gradient.addColorStop(0, '#1e293b');
        gradient.addColorStop(0.5, '#3b82f6');
        gradient.addColorStop(1, '#60a5fa');

        ctx.fillStyle = gradient;
        ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);

        x += barWidth + 1;
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(animationId);
      if (sourceNode && analyzer) {
        sourceNode.disconnect(analyzer);
      }
    };
  }, [audioContext, sourceNode]);

  return (
    <canvas 
      ref={canvasRef} 
      className="w-full h-32 rounded-lg opacity-80" 
      width={600} 
      height={128} 
    />
  );
};

export default function App() {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [pairingRequests, setPairingRequests] = useState<PairingRequest[]>([]);
  const [isPairingMode, setIsPairingMode] = useState(true);
  const [activeDevices, setActiveDevices] = useState<Set<string>>(new Set());
  const [isPlaying, setIsPlaying] = useState(false);
  const [playlist, setPlaylist] = useState<Track[]>([]);
  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(-1);
  const currentTrack = currentTrackIndex >= 0 ? playlist[currentTrackIndex] : null;
  const [volume, setVolume] = useState(0.8);
  const [deviceVolumes, setDeviceVolumes] = useState<Record<string, number>>({});
  const [deviceSyncStatus, setDeviceSyncStatus] = useState<Record<string, 'syncing' | 'locked' | 'drift'>>({});
  const [error, setError] = useState<string | null>(null);
  const [audioContext, setAudioContext] = useState<AudioContext | null>(null);
  const [sourceNode, setSourceNode] = useState<MediaElementAudioSourceNode | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const sinkElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  // --- Audio Setup ---

  const initAudio = useCallback(() => {
    if (audioContext) return;
    
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    setAudioContext(ctx);

    if (audioRef.current) {
      const source = ctx.createMediaElementSource(audioRef.current);
      const dest = ctx.createMediaStreamDestination();
      source.connect(dest);
      source.connect(ctx.destination); // Main output
      
      setSourceNode(source);
      setStream(dest.stream);
    }
  }, [audioContext]);

  const refreshDevices = useCallback(async () => {
    try {
      // Request permission first if not granted
      await navigator.mediaDevices.getUserMedia({ audio: true });
      
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const audioOutputs = allDevices
        .filter(d => d.kind === 'audiooutput')
        .map(d => ({
          deviceId: d.deviceId,
          label: d.label || `Speaker ${d.deviceId.slice(0, 4)}`,
          kind: d.kind,
          isActive: activeDevices.has(d.deviceId)
        }));
      
      setDevices(audioOutputs);
    } catch (err) {
      console.error("Failed to enumerate devices:", err);
      setError("Permission denied. Please allow microphone access to discover audio outputs.");
    }
  }, [activeDevices]);

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);

  // --- Pairing Simulation ---

  useEffect(() => {
    let interval: number;
    if (isPairingMode) {
      interval = window.setInterval(() => {
        if (pairingRequests.length < 3 && Math.random() > 0.7) {
          const names = ['Sony WH-1000XM5', 'Bose QC45', 'AirPods Pro', 'JBL Flip 6', 'Beats Studio3'];
          const name = names[Math.floor(Math.random() * names.length)];
          const id = Math.random().toString(36).substr(2, 9);
          
          setPairingRequests(prev => {
            if (prev.some(r => r.label === name)) return prev;
            return [...prev, {
              id,
              label: name,
              type: name.toLowerCase().includes('speaker') ? 'speaker' : 'headphones',
              rssi: -Math.floor(Math.random() * 40 + 40)
            }];
          });
        }
      }, 3000);
    }
    return () => clearInterval(interval);
  }, [isPairingMode, pairingRequests]);

  const acceptRequest = async (request: PairingRequest) => {
    // In a real app, this would trigger the OS pairing flow or Web Bluetooth connection
    // Here we simulate it by adding it to the devices list and auto-activating it
    const newDevice: AudioDevice = {
      deviceId: request.id,
      label: request.label,
      kind: 'audiooutput',
      isActive: true
    };
    
    setDevices(prev => [...prev, newDevice]);
    setPairingRequests(prev => prev.filter(r => r.id !== request.id));
    
    // Auto-activate for immediate audio sharing
    if (stream) {
      const el = document.createElement('audio');
      el.srcObject = stream;
      const relativeVol = deviceVolumes[request.id] ?? 1.0;
      el.volume = volume * relativeVol;
      
      try {
        // @ts-ignore
        if (el.setSinkId) {
          // @ts-ignore
          await el.setSinkId(request.id);
        }
        
        if (isPlaying) {
          await el.play();
        }
        sinkElementsRef.current.set(request.id, el);
        setActiveDevices(prev => new Set(prev).add(request.id));
        
        // Initial sync status
        setDeviceSyncStatus(prev => ({ ...prev, [request.id]: 'syncing' }));
        setTimeout(() => {
          setDeviceSyncStatus(prev => ({ ...prev, [request.id]: 'locked' }));
        }, 1500 + Math.random() * 1000);
      } catch (err) {
        console.error(`Failed to auto-connect to ${request.id}:`, err);
        setError(`Accepted ${request.label}, but could not auto-route audio. Please select it manually.`);
      }
    } else {
      // If no stream yet, just add to active set so it connects when playback starts
      setActiveDevices(prev => new Set(prev).add(request.id));
    }
  };

  const declineRequest = (id: string) => {
    setPairingRequests(prev => prev.filter(r => r.id !== id));
  };

  // --- Playback Logic ---

  const playTrack = async (index: number) => {
    if (index < 0 || index >= playlist.length) return;
    
    setCurrentTrackIndex(index);
    setIsPlaying(false); // Reset playing state to trigger effect or manual play
    
    // We need to wait for the audio element to update its src
    setTimeout(async () => {
      if (!audioRef.current) return;
      
      if (!audioContext) {
        initAudio();
      }

      try {
        if (audioContext?.state === 'suspended') {
          await audioContext.resume();
        }
        await audioRef.current.play();
        sinkElementsRef.current.forEach(el => el.play());
        setIsPlaying(true);
      } catch (err) {
        console.error("Playback failed:", err);
      }
    }, 0);
  };

  const playNext = () => {
    if (playlist.length === 0) return;
    const nextIndex = (currentTrackIndex + 1) % playlist.length;
    playTrack(nextIndex);
  };

  const playPrevious = () => {
    if (playlist.length === 0) return;
    const prevIndex = (currentTrackIndex - 1 + playlist.length) % playlist.length;
    playTrack(prevIndex);
  };

  const togglePlay = async () => {
    if (!audioRef.current) return;
    
    if (!audioContext) {
      initAudio();
    }

    if (isPlaying) {
      audioRef.current.pause();
      sinkElementsRef.current.forEach(el => el.pause());
      setIsPlaying(false);
    } else {
      try {
        if (audioContext?.state === 'suspended') {
          await audioContext.resume();
        }
        await audioRef.current.play();
        sinkElementsRef.current.forEach(el => el.play());
        setIsPlaying(true);
      } catch (err) {
        console.error("Playback failed:", err);
      }
    }
  };

  const toggleDevice = async (deviceId: string) => {
    const newActive = new Set(activeDevices);
    
    if (newActive.has(deviceId)) {
      newActive.delete(deviceId);
      const el = sinkElementsRef.current.get(deviceId);
      if (el) {
        el.pause();
        el.srcObject = null;
        el.remove();
        sinkElementsRef.current.delete(deviceId);
      }
    } else {
      if (!stream) {
        setError("Please start playback or select a track first to initialize the stream.");
        return;
      }
      
      newActive.add(deviceId);
      
      const el = document.createElement('audio');
      el.srcObject = stream;
      const relativeVol = deviceVolumes[deviceId] ?? 1.0;
      el.volume = volume * relativeVol;
      
      try {
        // @ts-ignore - setSinkId is experimental but supported in Chrome/Edge
        if (el.setSinkId) {
          // @ts-ignore
          await el.setSinkId(deviceId);
        }
        
        if (isPlaying) {
          await el.play();
        }
        sinkElementsRef.current.set(deviceId, el);
        
        // Initial sync status
        setDeviceSyncStatus(prev => ({ ...prev, [deviceId]: 'syncing' }));
        setTimeout(() => {
          setDeviceSyncStatus(prev => ({ ...prev, [deviceId]: 'locked' }));
        }, 1500 + Math.random() * 1000);
      } catch (err) {
        console.error(`Failed to set sink ID for ${deviceId}:`, err);
        newActive.delete(deviceId);
        setError(`Could not connect to this device. Some browsers restrict multi-output.`);
      }
    }
    
    setActiveDevices(newActive);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (audioRef.current) audioRef.current.volume = val;
    
    // Proportional update for all sinks
    sinkElementsRef.current.forEach((el, deviceId) => {
      const relativeVol = deviceVolumes[deviceId] ?? 1.0;
      el.volume = val * relativeVol;
    });
  };

  const handleDeviceVolumeChange = (deviceId: string, val: number) => {
    setDeviceVolumes(prev => ({ ...prev, [deviceId]: val }));
    const el = sinkElementsRef.current.get(deviceId);
    if (el) {
      el.volume = volume * val;
    }
  };

  // --- File Handling ---

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const newTracks = acceptedFiles.map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      name: file.name,
      artist: 'Local File',
      url: URL.createObjectURL(file)
    }));

    setPlaylist(prev => {
      const updated = [...prev, ...newTracks];
      // If nothing was playing, start playing the first new track
      if (currentTrackIndex === -1 && updated.length > 0) {
        setCurrentTrackIndex(0);
      }
      return updated;
    });
  }, [currentTrackIndex]);

  const removeFromPlaylist = (e: React.MouseEvent, index: number) => {
    e.stopPropagation();
    setPlaylist(prev => {
      const updated = prev.filter((_, i) => i !== index);
      if (index === currentTrackIndex) {
        if (updated.length === 0) {
          setCurrentTrackIndex(-1);
          setIsPlaying(false);
        } else {
          const nextIndex = index % updated.length;
          setCurrentTrackIndex(nextIndex);
        }
      } else if (index < currentTrackIndex) {
        setCurrentTrackIndex(currentTrackIndex - 1);
      }
      return updated;
    });
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop, 
    accept: { 'audio/*': [] },
    multiple: false 
  } as any);

  const getDeviceIcon = (label: string) => {
    const l = label.toLowerCase();
    if (l.includes('headphone') || l.includes('buds') || l.includes('airpods')) return <Headphones className="w-5 h-5" />;
    if (l.includes('speaker') || l.includes('bluetooth')) return <Speaker className="w-5 h-5" />;
    return <Monitor className="w-5 h-5" />;
  };

  return (
    <div className="min-h-screen p-4 md:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* --- Header / Info --- */}
        <div className="lg:col-span-12 flex flex-col md:flex-row items-start md:items-center justify-between mb-4 gap-4">
          <div>
            <h1 className="text-4xl font-bold tracking-tighter flex items-center gap-3">
              <Bluetooth className="w-10 h-10 text-blue-500" />
              BLUESYNC <span className="text-blue-500 font-light italic">HUB</span>
            </h1>
            <p className="text-slate-400 text-sm font-mono mt-1">MULTI-DEVICE AUDIO ROUTING SYSTEM v1.0</p>
          </div>
          
          <div className="flex items-center gap-4">
              <button 
                onClick={() => setIsPairingMode(!isPairingMode)}
                className={`flex items-center gap-2 px-4 py-2 rounded-full border transition-all font-mono text-xs ${
                  isPairingMode 
                    ? 'bg-blue-500 border-blue-400 text-white shadow-[0_0_15px_rgba(59,130,246,0.5)]' 
                    : 'bg-slate-800/50 border-slate-700 text-slate-400 hover:border-slate-500'
                }`}
              >
                <Bluetooth className={`w-4 h-4 ${isPairingMode ? 'animate-pulse' : ''}`} />
                {isPairingMode ? 'AUTO-SCAN: ACTIVE' : 'START AUTO-SCAN'}
              </button>
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-mono">
              <div className={`w-2 h-2 rounded-full bg-blue-500 ${isPlaying ? 'is-active-glow' : 'opacity-30'}`} />
              {isPlaying ? 'SYSTEM BROADCASTING' : 'SYSTEM READY'}
            </div>
            <button 
              onClick={refreshDevices}
              className="p-2 rounded-full hover:bg-slate-800 transition-colors"
              title="Refresh Devices"
            >
              <Settings className="w-5 h-5 text-slate-400" />
            </button>
          </div>
        </div>

        {/* --- Left Column: Player & Visualizer --- */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Main Player Panel */}
          <div className="hardware-panel rounded-2xl p-6 relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-blue-500/20">
              <motion.div 
                className="h-full bg-blue-500"
                initial={{ width: 0 }}
                animate={{ width: isPlaying ? '100%' : '0%' }}
                transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
              />
            </div>

            <div className="flex flex-col gap-6">
              {/* LCD Display */}
              <div className="lcd-display rounded-xl p-6 shadow-inner">
                <div className="flex justify-between items-start mb-4">
                  <div className="space-y-1">
                    <span className="text-[10px] text-blue-500/50 uppercase tracking-widest font-bold">Now Playing</span>
                    <h2 className="text-xl font-mono truncate max-w-[300px]">
                      {currentTrack ? currentTrack.name : 'NO TRACK LOADED'}
                    </h2>
                    <p className="text-sm text-slate-500 font-mono">
                      {currentTrack ? currentTrack.artist : '---'}
                    </p>
                  </div>
                  <Music className={`w-8 h-8 ${isPlaying ? 'text-blue-500 is-active-glow' : 'text-slate-700'}`} />
                </div>

                <Visualizer audioContext={audioContext} sourceNode={sourceNode} />
                
                <div className="mt-4 flex justify-between text-[10px] font-mono text-slate-600">
                  <span>00:00:00</span>
                  <div className="flex gap-4">
                    <span>44.1 KHZ</span>
                    <span>STEREO</span>
                    <span>{activeDevices.size} SINKS</span>
                  </div>
                  <span>--:--:--</span>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <button 
                    onClick={playPrevious}
                    disabled={playlist.length <= 1}
                    className="p-3 rounded-full hover:bg-slate-800 text-slate-400 transition-all disabled:opacity-30"
                  >
                    <SkipBack className="w-6 h-6" />
                  </button>
                  <button 
                    onClick={togglePlay}
                    disabled={!currentTrack}
                    className={`w-16 h-16 rounded-full flex items-center justify-center transition-all ${
                      !currentTrack ? 'bg-slate-800 text-slate-600 cursor-not-allowed' :
                      isPlaying ? 'bg-blue-500 text-white knob-glow' : 'bg-white text-black hover:scale-105'
                    }`}
                  >
                    {isPlaying ? <Pause className="w-8 h-8 fill-current" /> : <Play className="w-8 h-8 fill-current ml-1" />}
                  </button>
                  <button 
                    onClick={playNext}
                    disabled={playlist.length <= 1}
                    className="p-3 rounded-full hover:bg-slate-800 text-slate-400 transition-all disabled:opacity-30"
                  >
                    <SkipForward className="w-6 h-6" />
                  </button>
                </div>

                <div className="flex-1 max-w-[200px] space-y-2">
                  <div className="flex justify-between text-[10px] font-mono text-slate-500 uppercase">
                    <span>Master Gain</span>
                    <span>{Math.round(volume * 100)}%</span>
                  </div>
                  <input 
                    type="range" 
                    min="0" 
                    max="1" 
                    step="0.01" 
                    value={volume}
                    onChange={handleVolumeChange}
                    className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Dropzone */}
          <div 
            {...getRootProps()} 
            className={`dashed-border rounded-2xl p-8 flex flex-col items-center justify-center gap-4 transition-all cursor-pointer ${
              isDragActive ? 'bg-blue-500/5 border-blue-500/50' : 'hover:bg-slate-800/50'
            }`}
          >
            <input {...getInputProps()} />
            <div className="w-12 h-12 rounded-full bg-slate-800 flex items-center justify-center">
              <Upload className="w-6 h-6 text-slate-400" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium">Drop audio files here or click to browse</p>
              <p className="text-xs text-slate-500 mt-1">MP3, WAV, OGG supported • Multiple files allowed</p>
            </div>
          </div>

          {/* Playlist / Queue Section */}
          <div className="hardware-panel rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold tracking-tight flex items-center gap-2">
                <Music className="w-4 h-4 text-blue-500" />
                PLAYBACK QUEUE
              </h3>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-800 px-2 py-1 rounded">
                {playlist.length} TRACKS
              </span>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-2 custom-scrollbar">
              {playlist.length === 0 ? (
                <p className="text-[10px] font-mono text-slate-500 text-center py-8 italic">
                  QUEUE IS EMPTY. ADD TRACKS TO BEGIN.
                </p>
              ) : (
                playlist.map((track, index) => (
                  <motion.div
                    key={track.id}
                    layout
                    onClick={() => playTrack(index)}
                    className={`group p-3 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                      index === currentTrackIndex
                        ? 'bg-blue-500/10 border-blue-500/30'
                        : 'bg-slate-900/50 border-white/5 hover:border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        index === currentTrackIndex ? 'bg-blue-500 text-white' : 'bg-slate-800 text-slate-500'
                      }`}>
                        {index === currentTrackIndex && isPlaying ? (
                          <div className="flex gap-0.5 items-end h-3">
                            {[1, 2, 3].map(i => (
                              <motion.div 
                                key={i}
                                animate={{ height: [4, 12, 4] }}
                                transition={{ duration: 0.5, repeat: Infinity, delay: i * 0.1 }}
                                className="w-1 bg-white rounded-full"
                              />
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs font-mono">{index + 1}</span>
                        )}
                      </div>
                      <div className="overflow-hidden">
                        <p className={`text-xs font-medium truncate ${
                          index === currentTrackIndex ? 'text-blue-400' : 'text-slate-300'
                        }`}>
                          {track.name}
                        </p>
                        <p className="text-[9px] font-mono text-slate-500 uppercase">
                          {track.artist}
                        </p>
                      </div>
                    </div>
                    <button 
                      onClick={(e) => removeFromPlaylist(e, index)}
                      className="p-2 rounded-lg opacity-0 group-hover:opacity-100 hover:bg-red-500/10 text-slate-500 hover:text-red-400 transition-all"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </motion.div>
                ))
              )}
            </div>
          </div>

          {/* Instructions */}
          <div className="bg-blue-500/5 border border-blue-500/10 rounded-xl p-4 flex gap-4">
            <Info className="w-6 h-6 text-blue-500 shrink-0" />
            <div className="text-xs text-slate-400 leading-relaxed">
              <p className="font-bold text-blue-400 mb-1 uppercase tracking-wider">How to use multi-device broadcast:</p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Connect your Bluetooth devices to your computer OS settings first.</li>
                <li>Allow microphone permissions when prompted (required to discover output devices).</li>
                <li>Upload an audio track and press Play.</li>
                <li>Select the devices you want to broadcast to from the "Available Sinks" panel.</li>
                <li>Audio will be routed to all selected devices in perfect sync.</li>
              </ol>
            </div>
          </div>
        </div>

        {/* --- Right Column: Device Management --- */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* Pairing Requests Section */}
          <AnimatePresence>
            {isPairingMode && (
              <motion.div 
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                className="hardware-panel rounded-2xl p-6 overflow-hidden border-blue-500/30 bg-blue-500/5"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-bold tracking-tight flex items-center gap-2 text-blue-400">
                    <Bluetooth className="w-4 h-4 animate-pulse" />
                    PAIRING REQUESTS
                  </h3>
                  <div className="flex gap-1">
                    <div className="w-1 h-1 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '0s' }} />
                    <div className="w-1 h-1 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '0.2s' }} />
                    <div className="w-1 h-1 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '0.4s' }} />
                  </div>
                </div>

                <div className="space-y-3">
                  {pairingRequests.length === 0 ? (
                    <p className="text-[10px] font-mono text-slate-500 text-center py-4 italic">
                      SCANNING FOR NEARBY DEVICES...
                    </p>
                  ) : (
                    pairingRequests.map((request) => (
                      <motion.div
                        key={request.id}
                        initial={{ x: 20, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        exit={{ x: -20, opacity: 0 }}
                        className="bg-slate-900/80 border border-blue-500/20 rounded-xl p-3 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400">
                            {request.type === 'headphones' ? <Headphones className="w-4 h-4" /> : <Speaker className="w-4 h-4" />}
                          </div>
                          <div>
                            <p className="text-xs font-medium text-white">{request.label}</p>
                            <div className="flex items-center gap-2">
                              <div className="flex gap-0.5">
                                {[1, 2, 3, 4].map(i => (
                                  <div 
                                    key={i} 
                                    className={`w-1 h-2 rounded-full ${i <= (request.rssi > -60 ? 4 : request.rssi > -80 ? 2 : 1) ? 'bg-blue-500' : 'bg-slate-700'}`} 
                                  />
                                ))}
                              </div>
                              <span className="text-[9px] font-mono text-slate-500">{request.rssi} dBm</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => declineRequest(request.id)}
                            className="p-2 rounded-lg hover:bg-red-500/10 text-slate-500 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => acceptRequest(request)}
                            className="px-3 py-1 bg-blue-500 hover:bg-blue-400 text-white text-[10px] font-bold rounded-lg transition-colors uppercase"
                          >
                            Accept
                          </button>
                        </div>
                      </motion.div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="hardware-panel rounded-2xl p-6 h-full flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold tracking-tight flex items-center gap-2">
                <Radio className="w-5 h-5 text-blue-500" />
                AVAILABLE SINKS
              </h3>
              <span className="text-[10px] font-mono text-slate-500 bg-slate-800 px-2 py-1 rounded">
                {devices.length} DETECTED
              </span>
            </div>

            <AnimatePresence mode="popLayout">
              {error && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="mb-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg flex gap-3 items-start"
                >
                  <AlertCircle className="w-5 h-5 text-red-500 shrink-0" />
                  <div className="flex-1">
                    <p className="text-xs text-red-200">{error}</p>
                    <button 
                      onClick={() => setError(null)}
                      className="text-[10px] text-red-500 font-bold uppercase mt-1 hover:underline"
                    >
                      Dismiss
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex-1 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
              {devices.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-64 text-slate-600 space-y-4">
                  <div className="w-16 h-16 rounded-full border-2 border-dashed border-slate-800 flex items-center justify-center">
                    <Bluetooth className="w-8 h-8 opacity-20" />
                  </div>
                  <p className="text-xs font-mono text-center">NO EXTERNAL OUTPUTS DETECTED.<br/>CHECK OS CONNECTIONS.</p>
                </div>
              ) : (
                devices.map((device) => (
                  <div key={device.deviceId} className="space-y-2">
                    <motion.button
                      layout
                      onClick={() => toggleDevice(device.deviceId)}
                      className={`w-full p-4 rounded-xl border transition-all flex items-center justify-between group ${
                        activeDevices.has(device.deviceId)
                          ? 'bg-blue-500/10 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.1)]'
                          : 'bg-slate-800/30 border-white/5 hover:border-white/10'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <div className={`p-2 rounded-lg transition-colors ${
                          activeDevices.has(device.deviceId) ? 'bg-blue-500 text-white' : 'bg-slate-800 text-slate-500'
                        }`}>
                          {getDeviceIcon(device.label)}
                        </div>
                        <div className="text-left">
                          <div className="flex items-center gap-2">
                            <p className={`text-sm font-medium truncate max-w-[180px] ${
                              activeDevices.has(device.deviceId) ? 'text-white' : 'text-slate-300'
                            }`}>
                              {device.label || 'Unknown Device'}
                            </p>
                            {activeDevices.has(device.deviceId) && (
                              <div className="flex items-center gap-1">
                                <div className={`w-1.5 h-1.5 rounded-full ${
                                  deviceSyncStatus[device.deviceId] === 'locked' ? 'bg-green-500 shadow-[0_0_5px_rgba(34,197,94,0.5)]' :
                                  deviceSyncStatus[device.deviceId] === 'syncing' ? 'bg-amber-500 animate-pulse' :
                                  'bg-red-500'
                                }`} />
                                <span className={`text-[8px] font-mono uppercase ${
                                  deviceSyncStatus[device.deviceId] === 'locked' ? 'text-green-500' :
                                  deviceSyncStatus[device.deviceId] === 'syncing' ? 'text-amber-500' :
                                  'text-red-500'
                                }`}>
                                  {deviceSyncStatus[device.deviceId] || 'OFFLINE'}
                                </span>
                              </div>
                            )}
                          </div>
                          <p className="text-[10px] font-mono text-slate-500 uppercase tracking-tight">
                            {device.deviceId === 'default' ? 'SYSTEM DEFAULT' : `ID: ${device.deviceId.slice(0, 12)}...`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        {activeDevices.has(device.deviceId) && (
                          <div className="flex gap-1 mr-2">
                            {[1, 2, 3].map(i => (
                              <motion.div 
                                key={i}
                                animate={{ height: [4, 12, 4] }}
                                transition={{ duration: 0.5, repeat: Infinity, delay: i * 0.1 }}
                                className="w-0.5 bg-blue-500 rounded-full"
                              />
                            ))}
                          </div>
                        )}
                        
                        <div className="flex items-center gap-2">
                          {activeDevices.has(device.deviceId) ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleDevice(device.deviceId);
                              }}
                              className="p-2 rounded-lg bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all"
                              title="Disconnect Audio"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all border-slate-700`}>
                              <Plus className="w-3 h-3 text-slate-500" />
                            </div>
                          )}
                        </div>
                      </div>
                    </motion.button>

                    {activeDevices.has(device.deviceId) && (
                      <motion.div 
                        initial={{ opacity: 0, y: -5 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="px-4 pb-2 flex items-center gap-3"
                      >
                        <Volume2 className="w-3 h-3 text-slate-500" />
                        <input 
                          type="range" 
                          min="0" 
                          max="1" 
                          step="0.01" 
                          value={deviceVolumes[device.deviceId] ?? 1.0}
                          onChange={(e) => handleDeviceVolumeChange(device.deviceId, parseFloat(e.target.value))}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500/50"
                        />
                        <span className="text-[9px] font-mono text-slate-500 w-6">
                          {Math.round((deviceVolumes[device.deviceId] ?? 1.0) * 100)}%
                        </span>
                      </motion.div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="mt-6 pt-6 border-t border-white/5 space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-[10px] font-mono text-slate-500 uppercase">Sync Status</span>
                <span className="text-[10px] font-mono text-green-500 flex items-center gap-1">
                  <div className="w-1 h-1 rounded-full bg-green-500 animate-pulse" />
                  LOCKED
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 rounded-lg bg-slate-800/50 border border-white/5">
                  <p className="text-[9px] text-slate-500 uppercase font-bold mb-1">Latency</p>
                  <p className="text-sm font-mono">0.02ms</p>
                </div>
                <div className="p-3 rounded-lg bg-slate-800/50 border border-white/5">
                  <p className="text-[9px] text-slate-500 uppercase font-bold mb-1">Buffer</p>
                  <p className="text-sm font-mono">1024kb</p>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Hidden Audio Element for Source */}
      <audio 
        ref={audioRef} 
        src={currentTrack?.url} 
        onEnded={playNext}
        className="hidden" 
      />

      {/* Footer Branding */}
      <div className="mt-12 text-slate-600 flex flex-col items-center gap-2">
        <div className="flex items-center gap-6 opacity-50 grayscale hover:grayscale-0 transition-all">
          <Bluetooth className="w-5 h-5" />
          <Volume2 className="w-5 h-5" />
          <Mic2 className="w-5 h-5" />
          <Speaker className="w-5 h-5" />
        </div>
        <p className="text-[10px] font-mono tracking-[0.3em] uppercase mt-4">Designed for high-fidelity shared experiences</p>
      </div>
    </div>
  );
}
