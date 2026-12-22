"""Optional, local adb reverse for the disposable Android rehearsal."""
import os
import re
import shutil
import subprocess


PORT = 4279
ENDPOINT = f"tcp:{PORT}"


class UsbError(RuntimeError):
    """Only operator-facing messages. Never include device identifiers or adb output."""


class Cable:
    def __init__(self):
        self.adb = shutil.which("adb")
        if not self.adb:
            raise UsbError("ADB introuvable. Utilise le mode manuel sans --usb avec la redirection de Chrome.")
        self.serial, transport = self._device()
        # Refuse a pre-existing route before starting the HTTP server. Check
        # again just before binding because the local build takes some time.
        self._require_free(self._mapping(transport))
        self.owned = None

    def _run(self, *args):
        # Ignore remote server, device selector and tracing overrides. Keep
        # the user's normal local adb authorization and never start a shell.
        env = {k: os.environ[k] for k in ("PATH", "HOME", "USERPROFILE", "SystemRoot") if k in os.environ}
        try:
            proc = subprocess.run([self.adb, *args], env=env, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  timeout=10, check=True, text=True, encoding="utf-8")
            return proc.stdout.strip()
        except (OSError, UnicodeError, subprocess.SubprocessError):
            raise UsbError("Liaison USB indisponible. Vérifie le câble, le débogage USB et l’autorisation du poste.") from None

    def _device(self):
        lines = [line.split() for line in self._run("devices", "-l").splitlines() if line.strip()]
        if not lines or lines[0] != ["List", "of", "devices", "attached"] or len(lines) == 1:
            raise UsbError("Aucun téléphone détecté. Branche le câble de données et active le débogage USB.")
        if len(lines) != 2:
            raise UsbError("Plusieurs appareils détectés. Garde uniquement le téléphone d’essai et ferme les émulateurs.")
        row = lines[1]
        if len(row) < 2 or row[1] != "device":
            raise UsbError("Déverrouille le téléphone et autorise le débogage USB sur ce poste de confiance.")
        # -d only accepts USB. Pin subsequent commands to this connection's
        # numeric transport, which changes when a cable is unplugged.
        ids = [part.split(":")[1] for part in row if re.fullmatch(r"transport_id:[1-9][0-9]*", part)]
        if len(ids) != 1 or row[0] == "unknown" or self._run("-d", "get-serialno") != row[0]:
            raise UsbError("Téléphone USB non identifié. Utilise le mode manuel avec Chrome.")
        return row[0], ids[0]

    def _mapping(self, transport):
        rows = [line.split() for line in self._run("-t", transport, "reverse", "--list").splitlines() if line.strip()]
        if any(len(row) not in (2, 3) for row in rows):
            raise UsbError("Liste de redirections USB illisible. Vérifie la liaison dans Chrome.")
        return [row[-1] for row in rows if row[-2] == ENDPOINT]

    @staticmethod
    def _require_free(current):
        if current:
            raise UsbError(f"Le port {PORT} est déjà redirigé sur le téléphone. La redirection existante est conservée.")

    def connect(self):
        serial, transport = self._device()
        if serial != self.serial:
            raise UsbError("Le téléphone a changé. Rebranche le téléphone utilisé au début de l’essai.")
        current = self._mapping(transport)
        if self.owned == transport and current == [ENDPOINT]:
            return
        self.owned = None
        self._require_free(current)
        self._run("-t", transport, "reverse", "--no-rebind", ENDPOINT, ENDPOINT)
        self.owned = transport
        if self._mapping(transport) != [ENDPOINT]:
            raise UsbError("Redirection USB non confirmée. Vérifie le câble et l’autorisation du poste.")

    def close(self):
        transport = self.owned
        if transport is None:
            return
        if self._run("-t", transport, "get-serialno") != self.serial:
            raise UsbError("Téléphone différent. Aucune redirection supprimée.")
        if self._mapping(transport) == [ENDPOINT]:
            self._run("-t", transport, "reverse", "--remove", ENDPOINT)
            if self._mapping(transport) == [ENDPOINT]:
                raise UsbError("Retrait de la redirection USB non confirmé.")
        self.owned = None
