# Resume.AI 🤖📝

Resume.AI is an AI-powered resume optimizer and template generator. It allows users to upload their existing resume in PDF format, receive a detailed ATS optimization score and recruiter recommendations using Gemini, edit the parsed details in real-time, and download the resume in various clean, print-perfect templates.

The project is built with a **zero-dependency backend architecture** (using Node's native HTTP/HTTPS modules) and a lightweight frontend (Vanilla HTML, CSS, JS, and client-side PDF.js), bypassing dependency restrictions.

---

## 🔄 Application Workflow

GitHub renders the Mermaid workflow diagram below detailing the execution process:

```mermaid
graph TD
    A[User Uploads PDF] --> B[PDF.js Client-Side Text Extraction]
    B --> C[Send raw text to Node.js backend]
    C --> D[Backend routes requests to Gemini API]
    D --> D1[Endpoint /api/scan: ATS Review & Score]
    D --> D2[Endpoint /api/parse: Structured Schema Mapping]
    D1 & D2 --> E[Exhaustive JSON response sent to client]
    E --> F[Client populates Interactive Form Editor]
    E --> G[A4 Preview Sheet renders active template]
    F -->|Realtime Input Change| G
    G --> H[Template selector changes layout dynamically]
    G --> I[Download: Spawns hidden iframe & prints searchable A4 PDF]
```

---

## ✨ Features

- **Client-Side PDF Parsing**: Extracts raw text blocks directly in the browser using PDF.js without file storage.
- **ATS Match Score & Feedback**: Receives score breakdowns and action-verb improvements categorized into Formatting, Impact, and Keywords.
- **Robust Field Mapping**: Resolves LLM response variances dynamically to prevent applicant data loss.
- **Interactive Live Editor**: Side-by-side editing pane allows users to tweak experience, projects, education, and skills in real-time.
- **Searchable Vector PDFs**: Bypasses image rendering to print native searchable text (which ATS parsers require).
- **Template Suite**:
  1. **Original Text (As Uploaded)**: HTML5 canvas rendering of original pages.
  2. **Classic Professional**: Georgia serif, centered headers, clean dividers.
  3. **Modern Minimalist**: Sans-serif, asymmetric two-column sidebar.
  4. **Developer Monospace**: Monospace tags and grids for software roles.
  5. **Creative Timeline**: Outfit typography and experience vertical indicators.

---

## 🚀 Installation & Local Run

### 1. Set Up Environment variables
In the root directory of the project, create a `.env` file and insert your Gemini API Key:
```env
GEMINI_API_KEY="your_gemini_api_key"
```

### 2. Start the Server
Run the zero-dependency Node.js server:
```bash
node server.js
```

### 3. Open the App
Go to your browser and visit:
**[http://localhost:3000](http://localhost:3000)**
