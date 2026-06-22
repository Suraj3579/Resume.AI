const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');

// Simple .env parser to read GEMINI_API_KEY
function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8');
    envContent.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return;
      const firstEq = trimmed.indexOf('=');
      if (firstEq === -1) return;
      const key = trimmed.slice(0, firstEq).trim();
      const val = trimmed.slice(firstEq + 1).trim();
      // Remove surrounding quotes if they exist
      process.env[key] = val.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    });
  }
}
loadEnv();

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Call Gemini API using built-in https module
function callGemini(apiKey, prompt, systemInstruction) {
  return new Promise((resolve, reject) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const payload = JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: prompt
            }
          ]
        }
      ],
      systemInstruction: systemInstruction ? {
        parts: [
          {
            text: systemInstruction
          }
        ]
      } : undefined,
      generationConfig: {
        responseMimeType: "application/json"
      }
    });

    const options = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) {
            reject(new Error(`API responded with code ${res.statusCode}: ${data}`));
            return;
          }
          const parsed = JSON.parse(data);
          if (parsed.candidates && parsed.candidates[0] && parsed.candidates[0].content && parsed.candidates[0].content.parts && parsed.candidates[0].content.parts[0]) {
            const textResult = parsed.candidates[0].content.parts[0].text;
            resolve(textResult);
          } else {
            reject(new Error('Invalid response structure from Gemini API: ' + data));
          }
        } catch (e) {
          reject(e);
        }
      });
    });

    req.on('error', (e) => {
      reject(e);
    });

    req.write(payload);
    req.end();
  });
}

// Call Gemini API with automatic retry for transient errors (e.g., 503 Service Unavailable, 429 Rate Limit)
function callGeminiWithRetry(apiKey, prompt, systemInstruction, retries = 3, delay = 2000) {
  return new Promise((resolve, reject) => {
    function attempt(remaining) {
      callGemini(apiKey, prompt, systemInstruction)
        .then(resolve)
        .catch(err => {
          const errStr = err.message || '';
          const isTransient = errStr.includes('503') || errStr.includes('429') || 
                              errStr.includes('Service Unavailable') || 
                              errStr.includes('overloaded') || 
                              errStr.includes('resource') || 
                              errStr.includes('quota');
          
          if (isTransient && remaining > 0) {
            console.warn(`Gemini API transient error encountered. Retrying in ${delay}ms... (${remaining} retries remaining)`);
            setTimeout(() => {
              attempt(remaining - 1);
            }, delay);
          } else {
            reject(err);
          }
        });
    }
    attempt(retries);
  });
}

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404 Not Found');
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`500 Internal Server Error: ${err.code}`);
      }
    } else {
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    }
  });
}

const server = http.createServer((req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // API Endpoints
  if (req.method === 'POST' && (pathname === '/api/scan' || pathname === '/api/parse')) {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const resumeText = payload.text;
        
        if (!resumeText) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Resume text is required' }));
          return;
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey || apiKey === 'your_gemini_api_key_here') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Gemini API key is not configured. Please create a .env file with GEMINI_API_KEY and restart the server.' }));
          return;
        }

        let systemInstruction = '';
        if (pathname === '/api/scan') {
          systemInstruction = `You are an expert ATS (Applicant Tracking System) recruiter and resume reviewer. Your job is to analyze the provided resume text, give it an ATS-friendliness score from 0 to 100, and provide structured feedback.
You must return your response in JSON format matching this schema:
{
  "score": number,
  "summary": "a high level summary of the resume's strength and weaknesses",
  "categories": {
    "formatting": {
      "score": number,
      "feedback": ["bullet point 1", "bullet point 2"]
    },
    "impact": {
      "score": number,
      "feedback": ["bullet point 1", "bullet point 2"]
    },
    "keywords": {
      "score": number,
      "feedback": ["bullet point 1", "bullet point 2"]
    }
  }
}
Do not include any backticks or markdown formatting around the JSON. Return only the raw JSON.`;
        } else {
          systemInstruction = `You are a professional resume parser. Your job is to parse the raw text of a resume and extract ALL information into a structured JSON format.
Make sure to clean up formatting, standardise dates, and group skills.
CRITICAL INSTRUCTION: Do NOT summarize, shorten, merge, or omit any work experience descriptions, bullet points, education items, projects, or skills. You must preserve ALL details and descriptions exactly as they appear in the source text. If a work experience has 5 bullet points, you must output all 5 bullet points. Do not lose any details!

You must return your response in JSON format matching this schema:
{
  "personalInfo": {
    "name": "Full Name of the Candidate (e.g., John Doe)",
    "title": "Professional Title (e.g. Software Engineer)",
    "email": "Email Address",
    "phone": "Phone Number",
    "location": "City, State or Country",
    "website": "Personal Website URL (or empty string)",
    "linkedin": "LinkedIn URL (or empty string)",
    "github": "GitHub URL (or empty string)"
  },
  "summary": "Professional summary or objective",
  "experience": [
    {
      "company": "Company Name",
      "position": "Job Title",
      "location": "Location",
      "startDate": "Start Date",
      "endDate": "End Date or Present",
      "description": [
        "Exhaustive bullet point detail 1",
        "Exhaustive bullet point detail 2"
      ]
    }
  ],
  "education": [
    {
      "institution": "University/School Name",
      "degree": "Degree and Major",
      "location": "Location",
      "startDate": "Start Date",
      "endDate": "End Date"
    }
  ],
  "skills": ["Skill 1", "Skill 2", "Skill 3"],
  "projects": [
    {
      "name": "Project Name",
      "description": "Short description of what the project is",
      "technologies": ["Tech 1", "Tech 2"],
      "url": "Project Link (or empty string)"
    }
  ]
}
Do not include any backticks or markdown formatting around the JSON. Return only the raw JSON.`;
        }

        callGeminiWithRetry(apiKey, resumeText, systemInstruction)
          .then(resultText => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(resultText);
          })
          .catch(err => {
            console.error('Gemini API Error:', err);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Failed to process with Gemini: ' + err.message }));
          });

      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON request' }));
      }
    });
    return;
  }

  // Handle Static Files
  let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  if (safePath === '/' || safePath === '\\') {
    safePath = '/index.html';
  }
  const filePath = path.join(PUBLIC_DIR, safePath);

  // Check if file is inside public directory to prevent directory traversal
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('403 Forbidden');
    return;
  }

  serveFile(res, filePath);
});

server.listen(PORT, () => {
  console.log(`Resume.AI server is running at http://localhost:${PORT}`);
  console.log(`Serving static files from ${PUBLIC_DIR}`);
});
