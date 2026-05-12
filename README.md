# rescosmo

Chatbot AI untuk mensimulasikan keputusan hidup dengan kombinasi decision support, memory lokal, dan perspektif kosmik.

## Konsep

User memasukkan keputusan atau masalah hidup, lalu bot membuat:

- simulasi timeline 3 bulan
- analisis risiko
- skenario best, realistic, dan worst case
- refleksi kosmik/filosofis
- pertanyaan lanjutan untuk memperkaya konteks

Memory disimpan di browser memakai `localStorage`, jadi aplikasi tetap bisa mengingat konteks percakapan sebelumnya tanpa login.
Tombol logout akan menghapus nama, chat, dan memory lokal lalu mengembalikan user ke layar input nama.

## Teknologi

- Node.js
- Express
- Gemini API lewat REST `generateContent`
- HTML, CSS, dan JavaScript vanilla
- Browser `localStorage` untuk memory user

## Menjalankan Project

1. Install dependency:

   ```bash
   npm install
   ```

2. Buat file `.env` dari contoh:

   ```bash
   cp .env.example .env
   ```

3. Isi API key:

   ```env
   GEMINI_API_KEY=isi_api_key_gemini_kamu
   GEMINI_MODEL=gemini-2.5-flash
   PORT=3000
   ```

4. Jalankan server:

   ```bash
   npm start
   ```

5. Buka:

   ```text
   http://localhost:3000
   ```

## Catatan

Tanpa `GEMINI_API_KEY`, UI tetap terbuka, tetapi chat AI akan menampilkan pesan setup key.
