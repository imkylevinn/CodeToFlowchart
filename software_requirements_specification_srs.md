# Software Requirements Specification (SRS)
**Nama Proyek:** C-to-Flowchart Generator Web App  
**Versi:** 1.7

**Deskripsi:** Aplikasi berbasis web untuk mengonversi kode sumber bahasa pemrograman C menjadi diagram alir (*flowchart*) secara otomatis berdasarkan standar simbol diagram alir yang telah ditentukan.

---

## 1. Gambaran Umum Proyek
* **Tujuan:** Menyediakan alat bantu visualisasi algoritma yang menerjemahkan sintaks bahasa C secara akurat menjadi simbol-simbol flowchart standar.
* **Target Pengguna:** Mahasiswa, dosen/pengajar, dan pengembang perangkat lunak yang membutuhkan dokumentasi visual dari logika kode program C.
* **Ruang Lingkup:** Aplikasi menerima masukan berupa kode bahasa C (melalui editor teks atau unggah file), melakukan analisis sintaks (*parsing*), merender diagram alir interaktif sesuai standar simbol, serta menyediakan fitur ekspor ke berbagai format dokumen/gambar.

---

## 2. Aturan Pemetaan Simbol (Core Logic Requirements)
Mesin *parser* (AST - *Abstract Syntax Tree*) wajib memetakan setiap konstruksi sintaks bahasa C ke dalam **7 simbol standar** berikut. Titik pertemuan cabang direpresentasikan langsung oleh garis alir tanpa node connector tambahan. Workspace kanvas tidak dibatasi ukuran halaman cetak dan dinavigasi dengan *pan* serta *zoom*.

| No | Simbol Visual | Nama Simbol | Fungsi Standar | Ketentuan Pemetaan Sintaks Bahasa C |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Kapsul / Stadion** | `TERMINATOR` | Permulaan/akhir program | • Awal fungsi utama `int main()` atau `void main()` (label: **Start** / **Mulai**).<br>• Akhir fungsi utama `main()` atau pernyataan `return` di akhir program (label: **End** / **Selesai**). |
| 2 | **Garis Panah** | `GARIS ALIR (FLOW LINE)` | Arah aliran program | • Garis berarah yang menghubungkan antar simbol secara berurutan.<br>• Memuat label `Yes` dan `No` saat keluar dari simbol `DECISION` kondisional/perulangan.<br>• Menggunakan jalur orthogonal; flow utama berada pada satu sumbu vertikal. |
| 3 | **Segi Enam (Hexagon)** | `PREPARATION` | Proses inisialisasi / pemberian harga awal | • Deklarasi variabel & tipe data (misal: `int a, b;`, `char nama[50];`).<br>• Inisialisasi nilai awal (misal: `int count = 0;`, `float phi = 3.14;`).<br>• Definisi konstanta preprocessor (`#define MAX 100`). |
| 4 | **Persegi Panjang** | `PROSES` | Proses perhitungan / pengolahan data | • Operasi aritmatika dan logika (misal: `luas = p * l;`, `total += harga;`).<br>• Perubahan nilai/penugasan ulang (*re-assignment*) setelah variabel dideklarasikan.<br>• Operasi increment/decrement (`i++`, `count--`). |
| 5 | **Jajar Genjang** | `INPUT/OUTPUT DATA` | Proses input/output data, parameter, informasi | • Fungsi masukan standar C (`scanf()`, `gets()`, `fgets()`, `getchar()`).<br>• Fungsi keluaran standar C (`printf()`, `puts()`, `putchar()`). |
| 6 | **Persegi Panjang Garis Ganda** | `PREDEFINED PROCESS (SUB PROGRAM)` | Permulaan sub program / proses menjalankan sub program | • Pemanggilan fungsi buatan pengguna (*user-defined function*) di dalam `main()` atau fungsi lain (misal: `hitungGaji(jam);`).<br>• Sistem juga harus men-generate diagram alir terpisah untuk definisi fungsi/sub-program tersebut dengan simbol `PREDEFINED PROCESS` atau `TERMINATOR` khusus sub-program sebagai kepalanya. |
| 7 | **Belah Ketupat (Diamond)** | `DECISION` | Perbandingan pernyataan, penyeleksian data | • Struktur percabangan: `if`, `else if`, dan `switch-case`.<br>• Kondisi evaluasi pada perulangan: `for`, `while`, dan `do-while`. |

---

## 3. Kebutuhan Fungsional (Functional Requirements)

### 3.1. Modul Input Kode (Code Editor)
* **FR-01:** Pengguna dapat mengetik atau menempel (*paste*) kode bahasa C secara langsung pada area editor.
* **FR-02:** Editor mendukung *syntax highlighting* bahasa C, penomoran baris (*line numbers*), dan *auto-indent*.
* **FR-03:** Pengguna dapat mengunggah file kode sumber berekstensi `.c` atau `.txt`.
* **FR-04:** Sistem menyediakan contoh kode (*sample templates*) seperti program percabangan, perulangan, dan fungsi agar pengguna dapat langsung mencoba fitur konversi.
* **FR-05:** Sistem melakukan validasi sintaks dan menampilkan indikator baris error yang jelas apabila kode C tidak dapat dikompilasi/diparsing.

### 3.2. Modul Analisis & Konversi (C-to-AST Engine)
* **FR-06:** Sistem mampu memisahkan pernyataan deklarasi/inisialisasi (`PREPARATION`) dengan pernyataan komputasi/penugasan (`PROSES`).
* **FR-06a:** Label node output wajib menampilkan teks literal yang dicetak dan, bila tersedia, ekspresi/variabel yang mengisi placeholder (contoh: `printf("Total = %d", total)` ditampilkan sebagai `Output: Total = %d | values: total`). Teks panjang di-wrap di dalam simbol tanpa terpotong.
* **FR-06b:** Inisialisasi pada bagian pertama header `for` harus ditampilkan sebagai node `PREPARATION` sebelum node `DECISION`, termasuk bila inisialisasi berupa penugasan seperti `i = 0`.
* **FR-07:** Sistem mampu mendeteksi sub-program (fungsi selain `main()`) dan membuatkan kanvas/tab terpisah untuk masing-masing sub-program tersebut.
* **FR-08:** Sistem mendukung struktur kontrol bersarang (*nested if* dan *nested loop*) serta menyusun alur panah dengan akurat.

### 3.3. Modul Visualisasi Kanvas (Flowchart Renderer)
* **FR-09:** Sistem menggunakan *Single-Column Vertical Spine Layout*: seluruh simbol pada satu flowchart memiliki koordinat `centerX` yang identik dan tersusun vertikal. Cabang kontrol hanya dirender melalui jalur panah orthogonal pada koridor kiri/kanan, bukan dengan menggeser simbol ke samping.
* **FR-10:** Pengguna dapat melakukan navigasi kanvas meliputi *Zoom In*, *Zoom Out*, *Reset Zoom*, *Fit to Screen*, dan *Pan* (geser layar). *Fit to Screen* menyesuaikan zoom berdasarkan ukuran diagram dan area kanvas yang tersedia.
* **FR-10a:** Ukuran kanvas mengikuti dimensi aktual diagram agar teks flowchart panjang tetap terbaca pada zoom normal; pengguna dapat memperbesar hingga 500% dan memperkecil hingga 1%.
* **FR-11:** Pengguna dapat menyunting label teks simbol, menggeser segmen atau titik belok jalur panah, serta memindahkan titik sambung pangkal dan kepala panah secara bebas di sepanjang tepi node. Titik sambung harus tetap menempel pada node saat node digeser, jalur panah tetap orthogonal, dan label cabang Yes/No mengikuti jalur panah saat jalur atau node digeser.
* **FR-12:** Kanvas mendukung flowchart berukuran besar tanpa simbol connector halaman; pengguna menavigasi diagram menggunakan *pan* dan *zoom*.
* **FR-12a:** Setiap simbol flowchart menyediakan nama aksesibel dan tooltip yang memuat label teks node secara lengkap, termasuk teks output yang telah diformat.

### 3.4. Modul Ekspor & Penyimpanan (Export)
* **FR-13:** Pengguna dapat mengunduh flowchart dalam format gambar resolusi tinggi (**PNG** dan **SVG**).
* **FR-14:** Pengguna dapat mencetak atau menyimpan flowchart sebagai dokumen **PDF**. Pemotongan halaman saat mencetak mengikuti mekanisme browser dan tidak mengubah diagram atau menambahkan simbol flowchart.

---

## 4. Kebutuhan Non-Fungsional (Non-Functional Requirements)
* **Performa (NFR-01):** Waktu pemrosesan dari kode C (hingga 500 baris) menjadi diagram visual harus selesai dalam waktu $\le 2$ detik.
* **Keamanan (NFR-02):** Kode C tidak boleh dieksekusi secara langsung (*arbitrary code execution*) di sisi server. Proses analisis kode wajib dilakukan menggunakan *Static Code Analysis* (AST Parser) di sisi klien (*client-side*) atau di dalam lingkungan *sandbox* terisolasi.
* **Usabilitas & Responsivitas (NFR-03):** Antarmuka menggunakan tampilan *split-screen* (Editor Kode di sisi kiri, Kanvas Flowchart di sisi kanan) pada desktop dan tablet lanskap. Pada tablet berukuran kecil dan ponsel, pengguna dapat berpindah antara tampilan Editor Kode dan Flowchart tanpa kehilangan isi kode atau hasil diagram. Seluruh fungsi utama tetap dapat diakses melalui peramban modern dan interaksi sentuh.

---

## 5. Rekomendasi Arsitektur & Tech Stack
* **Frontend Framework:** React.js / Next.js atau Vanilla JS + Tailwind CSS.
* **Code Editor:** Monaco Editor atau CodeMirror 6 (dengan ekstensi bahasa C).
* **C Parser (AST):** `tree-sitter-c` (dikompilasi ke WebAssembly sehingga berjalan sangat cepat dan aman langsung di browser).
* **Layout & Rendering Engine:** Custom SVG Renderer dengan layout *Single-Column Vertical Spine*. Koordinat node dihitung pada satu `centerX`, sedangkan edge cabang menggunakan SVG orthogonal routing dan koridor kiri/kanan bertingkat. **Dilarang menggunakan Dagre.js, ELK.js, atau auto-layout lain yang menempatkan cabang/node secara menyamping.**
* **Export Library:** `html-to-image` (untuk PNG/SVG) dan mekanisme ekspor/cetak PDF browser.

---

## 6. Standarisasi Dual-Branch Decision

Setiap `DECISION` kondisional/perulangan wajib memiliki edge `Yes` dan `No`. Posisi node mengikuti satu vertical spine; cabang hanya dibedakan oleh routing edge.

### 6.1 Pemetaan Cabang Kondisional (`if`)

1. **Single `if` tanpa `else`:**
   - Edge `Yes` masuk ke node pertama dalam blok `if`.
   - Edge `No` melewati koridor kanan dan masuk ke sisi kanan node pertama setelah blok `if`.
   - Jalur bypass tidak boleh berakhir tanpa panah atau target.
2. **`if - else`:**
   - Edge `Yes` mengarah ke awal blok `if`; edge `No` mengarah ke awal blok `else`.
   - Kedua alur bergabung sebelum instruksi berikutnya.
   - Node kedua cabang tetap pada satu `centerX`; hanya edge cabang yang memakai koridor samping.

### 6.2 Pemetaan Perulangan

1. **`while` dan `for`:**
   - Edge `Yes` dari Bottom Vertex menuju Top Edge node pertama loop body.
   - Loop-back dari node terakhir body (atau increment untuk `for`) masuk ke Left Vertex Decision.
   - Edge `No` keluar melalui Right Vertex dan masuk ke Right Edge node pertama setelah loop.
2. **`do-while`:**
   - Loop body ditempatkan sebelum Decision pada spine.
   - Edge `Yes` keluar dari Bottom Vertex dan kembali ke Top Edge node pertama body melalui routing orthogonal.
   - Edge `No` keluar dari Right Vertex menuju instruksi sesudah loop melalui koridor kanan.

### 6.3 Pemisahan Komponen Header `for`

Header `for` wajib dipisahkan menjadi node berbeda:

1. Inisialisasi ditempatkan sebagai node `PREPARATION` sebelum Decision, termasuk penugasan awal seperti `i = 0` atau `i = 1`.
2. Kondisi pengecekan ditempatkan di dalam Decision, misalnya `i <= 3`.
3. Increment/decrement ditempatkan sebagai node `PROSES` di akhir loop body sebelum loop-back.
4. Increment/decrement tidak boleh digabungkan ke teks Decision.

Urutan standar: `i = 1` → `i <= 3` → loop body → `i++` → loop-back ke sisi kiri `i <= 3`.

---

## 7. Standar Single-Column, Geometri, dan Routing Panah

### 7.1 Single-Column Vertical Spine

1. Dilarang memakai Dagre.js, ELK.js, atau auto-layout lain yang menempatkan node/cabang ke kolom samping.
2. Semua node—termasuk terminator, preparation, process, I/O, decision, predefined process, dan node dalam struktur bersarang—wajib mempunyai `centerX` yang identik.
3. Node disusun vertikal. Posisi Y node berikutnya adalah posisi node sebelumnya ditambah tinggi node dan `nodeGapY` konstan (nilai rekomendasi: `45px`).
4. Percabangan, merge, bypass, dan loop-back direpresentasikan oleh edge saja; node tidak digeser ke kiri/kanan.
5. Pan dan zoom hanya mengubah transformasi tampilan kanvas, bukan hubungan koordinat spine.

### 7.2 Orientasi Edge pada Decision

Setiap `DECISION` memakai routing orthogonal dengan sudut $90^\circ$:

1. **Edge `Yes`:** berawal di Bottom Vertex, bergerak lurus ke bawah, dan berakhir pada Top Edge node berikutnya. Label `Yes` berada tepat di sebelah kanan segmen vertikal.
2. **Edge `No`:** berawal di Right Vertex dan bergerak horizontal menuju Right Gutter. Label `No` berada tepat di atas segmen horizontal.

### 7.3 Jalur Keluar `No` / Bypass

Untuk jalur `No` pada loop atau `if` tanpa `else`:

1. Mulai dari Right Vertex Decision dan bergerak horizontal ke Right Gutter.
2. Turun vertikal melewati seluruh isi struktur kontrol.
3. Pada tinggi node pertama setelah struktur, belok horizontal ke kiri.
4. Panah masuk langsung ke sisi kanan (`Right Edge`) node target tersebut.
5. Jalur tidak boleh memotong node atau loop body.

Path SVG standar:

```text
M ${decisionNode.right} ${decisionNode.centerY}
L ${gutterRightX} ${decisionNode.centerY}
L ${gutterRightX} ${targetAfterNode.centerY}
L ${targetAfterNode.right} ${targetAfterNode.centerY}
```

### 7.4 Loop-Back pada Koridor Kiri

Loop-back berawal dari sisi kiri (`Left Edge`) node terakhir loop body. Untuk `for`, node terakhir tersebut adalah proses increment/decrement. Rute wajib:

1. Bergerak horizontal ke Left Gutter.
2. Bergerak vertikal ke atas sampai sejajar dengan Decision loop.
3. Berbelok horizontal ke kanan.
4. Ujung panah masuk langsung ke Left Vertex Decision.

Loop-back tidak boleh diarahkan ke Top Vertex atau ke garis alir di atas Decision.

Path SVG standar:

```text
M ${lastNode.left} ${lastNode.centerY}
L ${gutterLeftX} ${lastNode.centerY}
L ${gutterLeftX} ${decisionNode.centerY}
L ${decisionNode.left} ${decisionNode.centerY}
```

### 7.5 Koridor Bertingkat untuk Struktur Bersarang

Setiap loop atau `if` memiliki `depth` / `nestingLevel`. Koordinat gutter dihitung dari batas spine node; hanya edge yang menggunakan gutter.

1. Struktur terdalam menggunakan koridor terdekat: `innerLeftX = nodeLeftX - 40` dan `innerRightX = nodeRightX + 60`.
2. Struktur luar menggunakan koridor yang semakin lebar: `gutterLeftX = nodeLeftX - (40 + depth * 35)` dan `gutterRightX = nodeRightX + (60 + depth * 45)`.
3. Koridor berbeda berdasarkan kedalaman sehingga loop-back dan bypass tidak saling bertabrakan.
4. Perhitungan gutter tidak boleh mengubah `centerX` node.

### 7.6 Routing dan Interaksi

1. Semua segmen edge harus horizontal atau vertikal; segmen diagonal dilarang.
2. Jalur keluar dan loop-back pada struktur bersarang menggunakan koridor terpisah berdasarkan kedalaman.
3. Segmen tidak boleh memotong simbol. Jika dua jalur harus berdekatan, gunakan offset gutter yang konsisten.
4. Pengguna tetap dapat melakukan pan/zoom. Penyuntingan label diperbolehkan.
5. Jika drag node diaktifkan, node hanya boleh bergeser vertikal dan `centerX` harus tetap identik dengan spine.
6. Gutter untuk beberapa struktur pada kedalaman yang sama wajib mendapat offset unik agar segmen vertikal dan horizontal tidak menimpa satu sama lain.

---

## 8. Stabilitas Tampilan untuk Kode Panjang

Sistem wajib menjaga seluruh antarmuka tetap berada pada ukuran viewport desktop atau responsif, meskipun pengguna memasukkan atau menempelkan kode sumber dalam jumlah baris yang sangat banyak.

### 8.1 Pembatasan Ukuran Layar

1. Elemen `body` dan `html` tidak boleh melebihi ukuran viewport.
2. Antarmuka utama tidak boleh menimbulkan scroll horizontal maupun vertical pada level halaman.
3. Tombol Konversi, unggah file, tema, dan toolbar kanvas wajib tetap berada di posisi yang dapat diakses.
4. Ukuran kode tidak boleh mengubah tinggi topbar, toolbar, atau ukuran workspace secara tidak terkontrol.

### 8.2 Kontrol Overflow Editor

1. Penomoran baris dan editor teks wajib memiliki area gulir internal.
2. Editor kode tidak boleh mengubah lebar atau tinggi viewport saat jumlah baris bertambah.
3. Area `.editor-shell` dan `.code-wrap` wajib dibatasi dengan `min-height: 0`, `max-height: 100%`, dan `overflow: hidden`.
4. Textarea wajib dibatasi pada lebar panel editor dengan `min-width: 0` dan `max-width: 100%`.
5. Baris panjang juga tidak boleh memengaruhi ukuran halaman; horizontal overflow wajib dikontrol oleh area gulir textarea.

### 8.3 Kontrol Overflow Kanvas

1. Panel kanvas wajib dibatasi pada area workspace yang tersisa.
2. Grid kanvas dan flowchart yang panjang tidak boleh memperbesar dimensi body.
3. Area kanvas wajib menggunakan `overflow: hidden` dan menyediakan navigasi melalui zoom, fit, dan pan.
4. Panjang flowchart tidak boleh memindahkan atau menutupi tombol Konversi dan toolbar ekspor.
5. Ukuran kanvas mengikuti `viewBox` diagram, dan *Fit to Screen* menghitung skala dari dimensi diagram serta area kanvas.

### 8.4 Aturan Pengujian Stabilitas

Sistem wajib lolos pengujian berikut:

1. Masukkan minimum 500 baris kode dan pastikan viewport tidak bertambah.
2. Tombol Konversi tetap terlihat dan dapat diklik.
3. Toolbar kanvas tetap terlihat dan dapat diklik.
4. Scroll halaman memiliki nilai yang sama dengan viewport, tanpa halaman yang ikut membesar.
5. Editor menggunakan scroll internal untuk baris dan kolom kode panjang.
6. Setelah simbol digeser secara horizontal atau vertikal, panah masuk dan keluar tetap menempel pada sisi simbol yang sesuai dan mempertahankan jalur orthogonal.
7. Pengguna dapat memilih panah, menggeser segmen dan titik belok, serta memastikan ujung panah tetap terhubung ke node.
8. Pengguna dapat memindahkan titik sambung kedua ujung panah di sepanjang tepi node dan memastikan titik sambung mengikuti node saat node digeser.
9. Pengguna dapat menggeser jalur panah bercabang dan memastikan label Yes/No ikut berpindah mengikuti jalurnya.

### 8.5 Responsivitas Ponsel dan Tablet

1. Pada lebar viewport **lebih dari 800px**, editor dan kanvas ditampilkan berdampingan. Pada lebar **800px atau kurang**, workspace menyediakan kontrol tampilan **Editor Kode** dan **Flowchart**; panel yang tidak dipilih disembunyikan tanpa menghapus atau mereset isinya.
2. Pada tampilan kecil, toolbar kanvas boleh membungkus menjadi beberapa baris. Tab fungsi dapat digulir secara horizontal dan kontrol zoom, *fit*, pan, serta ekspor tetap terlihat dan dapat digunakan.
3. Tombol unggah, konversi, tema, pergantian panel, serta kontrol kanvas tetap tersedia pada layar kecil. Jika teks tombol dipadatkan atau disembunyikan, nama aksesibelnya tetap harus tersedia.
4. Tinggi workspace mengikuti viewport yang terlihat, termasuk perubahan area browser pada perangkat seluler. Halaman tidak boleh mengalami scroll horizontal; editor dan kanvas menggunakan area gulir atau navigasi internal masing-masing.
5. Pan dan zoom kanvas harus dapat digunakan dengan sentuhan tanpa mengganggu interaksi tombol toolbar. Target sentuh kontrol utama harus cukup besar untuk digunakan dengan nyaman.
6. Verifikasi layout dan fungsi pada lebar viewport **320px, 375px, 768px, dan 1024px**: berpindah panel, mengedit kode, mengunggah file, mengonversi kode, memilih tab fungsi, menggunakan zoom/pan, mengganti tema, serta mengekspor diagram.
