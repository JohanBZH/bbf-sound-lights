# Système LED Audio-Réactif (Ubuntu + WLED + LedFx)

## 🏗 Synthèse de l'Architecture
Ce système est conçu pour garantir un flux vidéo/audio en direct sans latence, résistant aux coupures Internet, tout en permettant au PC hôte de conserver un accès au web.

*   **Audio :** Micro USB dédié défini comme entrée par défaut sur le PC.
*   **Traitement :** Conteneur Docker LedFx (analyse audio RMS/FFT et génération des trames lumineuses).
*   **Réseau WAN (Internet) :** Partage de connexion filaire (USB Tethering) depuis le téléphone vers le PC.
*   **Réseau LAN (Contrôle LED) :** Hotspot Wi-Fi généré par le PC (Ubuntu). Réseau fermé et dédié.
*   **Contrôleur LED :** ESP32 (WROOM) exécutant WLED, connecté au Hotspot du PC avec une adresse IP statique.
*   **Protocole :** DDP (Distributed Display Protocol) via UDP.

---

## 🚀 Procédure d'installation et de fonctionnement

### 1. Configuration de l'accès Internet (USB)
Cette étape libère la carte Wi-Fi du PC pour le contrôle des LED.
1. Connecter le téléphone au PC via un câble USB.
2. Sur le téléphone, activer le **Partage de connexion via USB** - forcer le passage en partage de co dans les settings

### 2. Configuration du réseau Wi-Fi de contrôle (Hotspot Ubuntu)
Création d'un point d'accès Wi-Fi dédié via NetworkManager. Par défaut, Ubuntu attribue l'adresse `10.42.0.1` à l'interface gérant le Hotspot.

Ouvrir un terminal et identifier l'interface Wi-Fi (généralement `wlp2s0`, `wlan0` ou similaire) avec la commande `ip a`. Ensuite, exécuter :

```bash
# Remplacer <WIFI_INTERFACE> par le nom de la carte Wi-Fi
nmcli con add type wifi ifname <WIFI_INTERFACE> con-name WLED_Live autoconnect yes ssid WLED_Live
nmcli con modify WLED_Live 802-11-wireless.mode ap 802-11-wireless.band bg ipv4.method shared
nmcli con modify WLED_Live wifi-sec.key-mgmt wpa-psk wifi-sec.psk "TonMotDePasse"

# Démarrer le Hotspot
nmcli con up WLED_Live

1. Setup du Réseau USB (Ubuntu 24.04)

L'objectif est d'établir la communication IP via le câble USB connecté entre le PC et l'ESP32.

    Identifier l'interface USB :
    Branchez l'ESP32. Ouvrez un terminal et exécutez :
    Bash

    ip link
    # ou
    dmesg | tail -n 20

    Repérez la nouvelle interface réseau (elle commence généralement par enx suivi d'une adresse MAC, ex: enx001122334455, ou usb0).

    Configurer l'interface via NetworkManager :
    Par défaut, Ubuntu tentera d'obtenir une IP via DHCP. Si votre firmware WLED n'agit pas comme serveur DHCP sur l'USB, configurez une IP statique. Dans cet exemple, l'hôte sera 192.168.42.1 et l'ESP32 devra être configuré sur 192.168.42.2.
    Bash

    # Remplacer INTERFACE_NAME par le nom trouvé à l'étape 1
    nmcli connection add type ethernet ifname INTERFACE_NAME con-name "WLED-USB" ip4 192.168.42.1/24
    nmcli connection up "WLED-USB"

    Vérification :
    Effectuez un ping vers l'IP USB de l'ESP32 :
    Bash

    ping 192.168.42.2

2. Setup du Réseau Wi-Fi

    Premier démarrage (Mode Point d'Accès) :
    Si WLED n'est pas encore configuré, il crée son propre réseau Wi-Fi.

        Connectez-vous au réseau Wi-Fi : WLED-AP

        Mot de passe : wled1234

    Configuration des identifiants locaux :

        Ouvrez un navigateur et allez sur http://4.3.2.1.

        Naviguez dans Config > WiFi Setup.

        Entrez le SSID et le mot de passe de votre routeur local.

        (Optionnel mais recommandé) Définissez une IP statique pour le Wi-Fi (ex: 192.168.1.50) pour retrouver facilement l'interface WLED sur votre réseau domestique.

        Enregistrez et redémarrez l'ESP32.

3. Setup de LedFx (Ubuntu 26.04)

Ubuntu 26.04 utilisant des environnements virtuels Python par défaut (PEP 668) et PipeWire pour l'audio, l'installation se fait via venv.

    Installer les dépendances système :
    LedFx a besoin de bibliothèques audio pour capturer le son du système.
    Bash

    sudo apt update
    sudo apt install python3-venv python3-pip python3-dev portaudio19-dev libasound2-dev zlib1g-dev gcc

    Créer l'environnement virtuel et installer LedFx :
    Bash

    # Création d'un dossier pour l'environnement LedFx
    mkdir -p ~/ledfx-env
    python3 -m venv ~/ledfx-env

    # Activation de l'environnement
    source ~/ledfx-env/bin/activate

    # Installation de LedFx
    pip install setuptools wheel
    pip install ledfx

    Démarrer LedFx :
    Bash

    # (Assurez-vous que l'environnement venv est activé)
    ledfx

    Astuce : Vous pouvez créer un alias ou un service systemd plus tard pour automatiser le démarrage.

    Configuration dans l'interface Web LedFx :

        Ouvrez votre navigateur sur http://127.0.0.1:8080.

        Allez dans l'onglet Devices et cliquez sur le bouton + pour ajouter WLED.

        Device Name : WLED-Bureau (ou autre).

        IP Address : Entrez l'adresse IP du réseau USB (ex: 192.168.42.2). Ne mettez pas l'IP Wi-Fi pour garantir la basse latence.

        Protocol : Sélectionnez DDP (plus performant que E1.31).

        Enregistrez.

    Capture Audio :
    Dans les paramètres de LedFx (Settings > Audio), sélectionnez l'interface de capture audio correspondante à votre sortie système (généralement un moniteur/loopback de PipeWire ou PulseAudio) pour que les effets réagissent au son du PC.