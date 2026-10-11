import { startAudioStream, stopAudioStream } from '../../audio-input/index.js'; // Chemin vers ton module compilé
import fs from 'fs/promises';
import path from 'path';

// Tableau pour stocker les mesures sur une fenêtre de 2 secondes
let volumeBuffer: number[] = [];
let maxTwoSecAverage = 0;

function handleStartLedSession(mainWindow: Electron.BrowserWindow, espIp: string, numLeds: number) {
    volumeBuffer = [];
    maxTwoSecAverage = 0;

    // On lance la fonction Rust en lui passant un callback JS
    startAudioStream(espIp, numLeds, (err, rms) => {
        if (err) return;
        
        if (rms !== undefined) {
            // 1. Envoyer le volume en temps réel au Renderer (React / Zustand)
            mainWindow.webContents.send('live-volume-update', rms);

            // 2. Gestion de la fenêtre glissante de 2 secondes pour la statistique
            volumeBuffer.push(rms);
            // Supposons un échantillonnage d'environ ~20-50 blocs par seconde, on garde les 2 dernières secondes
            if (volumeBuffer.length > 100) {
                volumeBuffer.shift();
            }

            // Calcul de la moyenne sur la fenêtre actuelle
            const currentAverage = volumeBuffer.reduce((a, b) => a + b, 0) / volumeBuffer.length;
            if (currentAverage > maxTwoSecAverage) {
                maxTwoSecAverage = currentAverage;
            }
        }
    });
}

async function handleStopLedSession(app: Electron.App) {
    // Stoppe le flux Rust (et donc l'UDP WLED)
    stopAudioStream();

    // Enregistrement CRUD JSON minimal
    const filePath = path.join(app.getPath('userData'), 'sessions.json');
    let sessions = [];
    try {
        const fileData = await fs.readFile(filePath, 'utf-8');
        sessions = JSON.parse(fileData);
    } catch (e) {
        // Fichier inexistant ou vide
    }

    const newSession = {
        id: Date.now(),
        timestamp: new Date().toISOString(),
        maxTwoSecAverage: maxTwoSecAverage,
    };

    sessions.push(newSession);
    await fs.writeFile(filePath, JSON.stringify(sessions, null, 2));
    console.Harness?.('Session enregistrée avec succès !');
}