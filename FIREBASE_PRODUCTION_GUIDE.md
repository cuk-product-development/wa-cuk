# Panduan Deploy Production di Google Cloud/Firebase

## Rekomendasi untuk aplikasi ini

Aplikasi ini bukan frontend Next.js statis. Ia menjalankan koneksi WhatsApp Web melalui Baileys, menyimpan sesi lokal di `.baileys_auth` (atau di private Vercel Blob saat berjalan di Vercel), dan menyimpan campaign di file JSON lokal (`data/campaigns.json` dan `data/messages.json`).

Karena itu, **jangan deploy seluruh aplikasi ke Firebase Hosting atau Vercel dengan asumsi koneksi WhatsApp dan file lokal akan persisten**. Platform function dapat mengganti atau menghentikan instance; filesystem-nya bukan penyimpanan permanen. Akibatnya koneksi WhatsApp dapat putus dan file data lokal bisa hilang.

Untuk mempertahankan cara kerja aplikasi saat ini, gunakan **Compute Engine VM dengan persistent disk**. VM tetap berada di project Google Cloud yang sama dengan Firebase. Firebase Hosting masih dapat digunakan untuk situs statis terpisah, tetapi tidak diperlukan untuk menjalankan aplikasi ini.

> **Penting sebelum dibuka ke internet:** endpoint `/api/campaigns` dan `/api/wa/*` belum memiliki autentikasi server-side. Proteksi halaman di browser bukan pengganti autentikasi API. Jangan publikasikan endpoint ini ke internet terbuka sebelum autentikasi API, otorisasi, dan pembatasan request ditambahkan. Untuk sementara, batasi akses memakai VPN/IAP atau firewall IP.

## Kalau harus gratis

Untuk aplikasi ini, **tidak ada opsi serverless gratis yang dapat dijanjikan tetap online sekaligus menjaga koneksi Baileys dan sesi lokal tetap hidup**:

- Firebase Spark cocok untuk hosting web statis, bukan proses Node.js persisten seperti aplikasi ini.
- Google Cloud Free Tier menyediakan satu VM `e2-micro` di region AS tertentu dan 30 GB-month persistent disk. RAM VM ini hanya 1 GB; performa Next.js dan Baileys perlu diuji.
- Cloud Run memiliki kuota gratis untuk pemakaian request-based, tetapi instance dapat scale-to-zero/restart dan filesystem tidak persisten. Itu tidak cocok sebagai proses WhatsApp yang harus selalu aktif.
- Firebase App Hosting memerlukan paket Blaze. Kuota gratis pada beberapa komponen bukan berarti seluruh aplikasi selalu gratis.
- Kredit Google Cloud $300 (jika akun memenuhi syarat) hanya berlaku selama 90 hari, bukan gratis permanen.

Sumber batas dan harga resmi: [Firebase plans](https://firebase.google.com/pricing), [Google Cloud Free Tier](https://cloud.google.com/free/docs/free-cloud-features), dan [Cloud Run pricing](https://cloud.google.com/run/pricing). Kuota dapat berubah; cek halaman resmi sebelum membuat resource.

### Pilihan tanpa biaya bulanan

Jalankan aplikasi pada PC yang selalu menyala dan gunakan akses privat, misalnya LAN atau VPN pribadi. Langkah dasarnya:

1. Pasang Node.js 22 atau lebih baru pada PC.
2. Salin source code ke PC, lalu jalankan `npm ci` dan `npm run build`.
3. Baileys tidak membutuhkan Chrome; koneksi WhatsApp aktif otomatis saat server dimulai.
4. Jalankan `npm start`; aplikasi memakai port 3007.
5. Pertahankan folder `.baileys_auth` dan `data/` pada disk PC, serta buat backup rutin.
6. Jangan membuka port aplikasi langsung ke internet. Gunakan VPN dan tambahkan autentikasi server-side sebelum dipakai dari jaringan luar.

Cara ini gratis jika PC dan internet sudah tersedia, tetapi PC harus menyala terus dan bukan hosting Firebase. Jika wajib berjalan di Google Cloud 24/7, gunakan VM dengan disk persisten atau pisahkan aplikasi menjadi backend WhatsApp persisten dan frontend Firebase/Vercel.

### Catatan Vercel

The Baileys authentication files and socket locks are stored in the `wa_session_storage` table in the same Supabase project used by the PHP backend, then restored to `/tmp` as a working copy. Run [`supabase/wa_session_storage.sql`](./supabase/wa_session_storage.sql) once in the Supabase SQL Editor. Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in each Vercel environment that will run the WhatsApp API. Keep the service-role key server-only; never use a `NEXT_PUBLIC_` prefix or commit the key. The database-backed lock reduces simultaneous socket initialization, but it is a lease and can expire if a serverless instance is suspended.

This only persists credentials and Signal keys; it does not keep a Baileys WebSocket alive. Vercel Functions can be frozen or replaced, and campaign JSON data still uses temporary local storage. Do not rely on Vercel alone for a guaranteed 24/7 connection or campaign database. For that, run Baileys on an always-on server with persistent storage and point the Vercel UI to that server's protected API. Never commit or share auth files or the Supabase service-role key.

If `/api/wa/init` reports a Supabase `401` or `403`, verify that the server-only `SUPABASE_SERVICE_ROLE_KEY` belongs to the project in `SUPABASE_URL`. If it reports that the table is missing, apply the SQL migration above. Session data in Supabase avoids Vercel Blob's quota, but Supabase project limits still apply.

## 1. Buat project dan aktifkan billing

1. Buka [Firebase Console](https://console.firebase.google.com/) dan buat project baru, atau pilih project yang sudah ada.
2. Pastikan project tersebut terhubung ke akun Google Cloud yang benar.
3. Upgrade ke paket **Blaze** dan atur budget alert di Google Cloud Billing.
4. Buka [Google Cloud Console](https://console.cloud.google.com/) dengan project yang sama.
5. Aktifkan **Compute Engine API** bila diminta.

Firebase Hosting statis saja tidak menjalankan proses Node.js persisten yang dibutuhkan oleh Baileys.

## 2. Buat VM production

Di Google Cloud Console:

1. Buka **Compute Engine → VM instances → Create instance**.
2. Pilih Ubuntu 22.04 LTS atau versi LTS yang masih didukung.
3. Untuk awal, gunakan setidaknya **2 vCPU dan 4 GB RAM** untuk Next.js dan Baileys.
4. Buat persistent boot disk minimal 30 GB. Tambahkan disk persistent terpisah jika ingin memisahkan data aplikasi.
5. Tetapkan static external IP jika aplikasi akan memakai domain.
6. Jangan membuka port 3007 ke publik. Nanti hanya Nginx pada port 80/443 yang menerima koneksi.
7. Batasi SSH menggunakan IAP atau IP admin yang diketahui.

Jalankan perintah berikut melalui SSH VM:

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install -y nginx ca-certificates curl gnupg
```

### Pasang Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version
npm --version
```

Baileys berjalan melalui WebSocket dan tidak membutuhkan Chrome/Chromium.

## 3. Salin kode aplikasi ke VM

Jangan salin `node_modules`, `.next`, `.env.local`, atau `.baileys_auth` dari komputer development.
Folder `.baileys_auth` berisi kredensial sesi WhatsApp; pasangkan nomor WhatsApp dari halaman QR setelah aplikasi production berjalan.

### Opsi A — upload arsip dari Windows

Di PowerShell pada folder project:

```powershell
tar.exe -czf wa-blast.tar.gz `
  --exclude=node_modules `
  --exclude=.next `
  --exclude=.baileys_auth `
  --exclude=.env.local `
  --exclude=.git `
  .

gcloud compute scp --zone ZONE wa-blast.tar.gz VM_NAME:~/wa-blast.tar.gz
```

Ganti `ZONE` dan `VM_NAME` dengan nilai VM. Google Cloud CLI harus sudah login dan menunjuk ke project yang benar.

Di VM:

```bash
sudo useradd --system --create-home --shell /bin/bash waapp
sudo mkdir -p /opt/whatsappJS
sudo tar -xzf ~/wa-blast.tar.gz -C /opt/whatsappJS
sudo chown -R waapp:waapp /opt/whatsappJS
```

Saat upload versi aplikasi berikutnya, **jangan menimpa folder `data/` atau `.baileys_auth/`**. Backup keduanya terlebih dahulu.

### Opsi B — clone repository

Jika project sudah ada di GitHub, clone repository ke `/opt/whatsappJS` dan pastikan repository tidak berisi `.env.local`, `.baileys_auth`, atau data production.

## 4. Install dependency dan build

```bash
cd /opt/whatsappJS
sudo -u waapp npm ci
sudo -u waapp npm run build
```

Pastikan folder berikut tersedia dan dapat ditulis oleh user `waapp`:

```bash
sudo -u waapp test -w /opt/whatsappJS/data
sudo -u waapp mkdir -p /opt/whatsappJS/.baileys_auth
sudo chown -R waapp:waapp /opt/whatsappJS/data /opt/whatsappJS/.baileys_auth
```

## 5. Atur environment production

Buat file environment di luar repository:

```bash
sudo install -o root -g waapp -m 640 /dev/null /etc/wa-blast.env
sudo nano /etc/wa-blast.env
```

Isi minimal:

```dotenv
NODE_ENV=production
```

Jangan memasukkan password atau token ke repository. Jika nanti ada secret, simpan di Secret Manager atau file environment dengan permission terbatas.

## 6. Jalankan sebagai service systemd

Buat `/etc/systemd/system/wa-blast.service`:

```ini
[Unit]
Description=WhatsApp JS Next.js application
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=waapp
Group=waapp
WorkingDirectory=/opt/whatsappJS
EnvironmentFile=/etc/wa-blast.env
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Aktifkan service:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now wa-blast
sudo systemctl status wa-blast
sudo journalctl -u wa-blast -f
```

Script `npm start` menjalankan Next.js pada port 3007, sesuai `package.json`.

## 7. Pasang Nginx dan HTTPS

Buat konfigurasi `/etc/nginx/sites-available/wa-blast` dan ganti `app.example.com` dengan domain sendiri:

```nginx
server {
    listen 80;
    server_name app.example.com;

    location / {
        proxy_pass http://127.0.0.1:3007;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 300;
    }
}
```

Aktifkan konfigurasi:

```bash
sudo ln -s /etc/nginx/sites-available/wa-blast /etc/nginx/sites-enabled/wa-blast
sudo nginx -t
sudo systemctl reload nginx
```

Atur DNS A record domain ke static IP VM, lalu pasang sertifikat:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d app.example.com
```

Di firewall Google Cloud, izinkan HTTPS (443) dan HTTP (80) bila diperlukan untuk redirect/validasi sertifikat. Jangan izinkan port 3007 dari internet.

## 8. Hubungkan WhatsApp

1. Buka `https://app.example.com/dashboard/qr-scanner`.
2. Tunggu QR muncul, lalu scan dari WhatsApp → **Perangkat tertaut**.
3. Periksa status koneksi pada dashboard.
4. Sesi tersimpan pada `/opt/whatsappJS/.baileys_auth`. Jangan hapus folder itu ketika deploy atau restart.

Status service:

```bash
sudo systemctl status wa-blast
sudo journalctl -u wa-blast --since "30 minutes ago"
```

## 9. Backup dan update

Backup sebelum update:

```bash
sudo systemctl stop wa-blast
sudo tar -czf /var/backups/wa-blast-$(date +%F-%H%M).tar.gz \
  /opt/whatsappJS/data \
  /opt/whatsappJS/.baileys_auth
```

Saat update:

1. Upload/ambil source baru tanpa `.env.local`, `data/`, atau `.baileys_auth/`.
2. Pertahankan data production dan sesi WhatsApp yang sudah ada.
3. Jalankan `npm ci` dan `npm run build`.
4. Jalankan `sudo systemctl restart wa-blast`.
5. Periksa `systemctl status`, log, status WhatsApp, QR, dan pengiriman pesan.

File JSON saat ini bukan database production yang aman untuk banyak request bersamaan. Gunakan hanya satu instance aplikasi dan backup rutin; sebelum scale-out atau penggunaan ramai, pindahkan campaign/messages ke database terkelola seperti Firestore atau Cloud SQL.

## Checklist sebelum production

- [ ] Autentikasi dan otorisasi server-side ditambahkan ke semua endpoint privat.
- [ ] Akses VM dibatasi; port 3007 tidak terbuka ke publik.
- [ ] HTTPS aktif dan domain mengarah ke static IP VM.
- [ ] `.env.local`, `.baileys_auth`, dan data pribadi tidak masuk Git.
- [ ] Backup `data/` dan `.baileys_auth/` tersimpan aman.
- [ ] Hanya satu instance menjalankan Baileys untuk akun WhatsApp tersebut.
- [ ] Campaign test dikirim hanya ke nomor yang memberi izin.
