package io.github.soryaluna.omnigaming;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.nio.charset.Charset;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 2.0.1 : cet appareil affiche le QR code et un autre le scanne : le même échange que sur PC (Sync.java, core/phonesync.js),
 * chiffré avec la clé du code. Seulement le réseau de la maison ; la porte se ferme seule après 10 minutes sans demande.
 * Java ordinaire, sans Android : essayé aussi sur PC.
 */
final class Host {
    interface Answer {
        String answer(String demand) throws Exception;
    }

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_BODY = 64 * 1024 * 1024;
    private static final long TTL = 10 * 60 * 1000L;
    private static final int MAX_BAD = 5;

    private final ServerSocket server;
    private final byte[] key = new byte[32];
    private final Answer answer;
    private volatile long last = System.currentTimeMillis();
    private volatile boolean open = true;
    private int bad;

    Host(Answer answer) throws IOException {
        this.answer = answer;
        new SecureRandom().nextBytes(key);
        server = new ServerSocket(0);
        server.setSoTimeout(2000);
        Thread loop = new Thread(new Runnable() {
            @Override
            public void run() {
                accept();
            }
        }, "omni-qr");
        loop.setDaemon(true);
        loop.start();
    }

    /** Le texte du QR code ; "" si l'appareil n'est sur aucun réseau local. */
    String code(List<String> hosts) {
        if (hosts.isEmpty()) return "";
        StringBuilder all = new StringBuilder();
        for (String h : hosts) all.append(all.length() == 0 ? "" : ",").append(h);
        return "omni1:" + all + ":" + server.getLocalPort() + ":" + base64url(key);
    }

    int port() {
        return server.getLocalPort();
    }

    boolean isOpen() {
        return open;
    }

    void close() {
        open = false;
        try {
            server.close();
        } catch (IOException e) {
            // déjà fermée
        }
    }

    /** Les adresses de cet appareil sur le réseau de la maison (ni réseau mobile ni VPN) ; 192.168 d'abord, quatre au plus. */
    static List<String> addresses() {
        List<String> out = new ArrayList<String>();
        try {
            for (NetworkInterface card : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String name = card.getName();
                if (!card.isUp() || card.isLoopback() || name.matches("(rmnet|tun|ppp|wg|dummy|p2p|ccmni|clat|v4-).*")) continue;
                for (InetAddress a : Collections.list(card.getInetAddresses())) {
                    String ip = a.getHostAddress();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress() && Sync.localAddress(ip) && !out.contains(ip)) out.add(ip);
                }
            }
        } catch (SocketException e) {
            return out;
        }
        Collections.sort(out, new Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return (a.startsWith("192.168.") ? 0 : 1) - (b.startsWith("192.168.") ? 0 : 1);
            }
        });
        return out.size() > 4 ? new ArrayList<String>(out.subList(0, 4)) : out;
    }

    private void accept() {
        while (open) {
            try {
                Socket socket = server.accept();
                try {
                    socket.setSoTimeout(30000);
                    serve(socket);
                } finally {
                    socket.close();
                }
            } catch (SocketTimeoutException e) {
                if (System.currentTimeMillis() - last > TTL) close();
            } catch (IOException e) {
                // une demande coupée : la suivante (ou la porte vient de se fermer)
            }
        }
    }

    private void serve(Socket socket) throws IOException {
        InputStream in = socket.getInputStream();
        OutputStream out = socket.getOutputStream();
        if (!Sync.localAddress(socket.getInetAddress().getHostAddress())) return;
        String head = head(in);
        if (head == null) return;
        String[] lines = head.split("\r\n");
        int length = -1;
        for (String line : lines) {
            if (line.toLowerCase(java.util.Locale.ROOT).startsWith("content-length:")) {
                try {
                    length = Integer.parseInt(line.substring(15).trim());
                } catch (NumberFormatException e) {
                    length = -1;
                }
            }
        }
        if (!lines[0].startsWith("POST /omni ") || length < 0 || length > MAX_BODY) {
            reply(out, 404, new byte[0]);
            return;
        }
        byte[] body = new byte[length];
        for (int got = 0; got < length;) {
            int n = in.read(body, got, length - got);
            if (n < 0) return;
            got += n;
        }
        String demand;
        try {
            demand = Sync.unseal(key, body, Sync.AAD_REQUEST);
        } catch (GeneralSecurityException e) {
            reply(out, 403, new byte[0]);
            if (++bad >= MAX_BAD) close();
            return;
        } catch (IOException e) {
            reply(out, 403, new byte[0]);
            return;
        }
        last = System.currentTimeMillis();
        byte[] sealed;
        try {
            sealed = Sync.seal(key, answer.answer(demand), Sync.AAD_REPLY);
        } catch (Exception e) {
            reply(out, 500, new byte[0]);
            return;
        }
        last = System.currentTimeMillis();
        reply(out, 200, sealed);
    }

    private static String head(InputStream in) throws IOException {
        StringBuilder head = new StringBuilder();
        int b;
        while ((b = in.read()) >= 0) {
            head.append((char) b);
            if (head.length() > 16384) return null;
            if (b == '\n' && head.length() >= 4 && head.substring(head.length() - 4).equals("\r\n\r\n")) return head.toString();
        }
        return null;
    }

    private static void reply(OutputStream out, int status, byte[] body) throws IOException {
        String head = "HTTP/1.1 " + status + (status == 200 ? " OK" : " Error") + "\r\nContent-Type: application/octet-stream\r\nContent-Length: "
                + body.length + "\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(UTF8));
        out.write(body);
        out.flush();
    }

    private static String base64url(byte[] data) {
        String abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < data.length; i += 3) {
            int v = (data[i] & 0xff) << 16 | (i + 1 < data.length ? (data[i + 1] & 0xff) << 8 : 0) | (i + 2 < data.length ? data[i + 2] & 0xff : 0);
            int n = i + 2 < data.length ? 4 : i + 1 < data.length ? 3 : 2;
            for (int k = 0; k < n; k++) out.append(abc.charAt((v >> (18 - 6 * k)) & 63));
        }
        return out.toString();
    }
}
