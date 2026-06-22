// Configure PDF.js Worker
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';

// Global Application State
let resumeData = {
  personalInfo: { name: '', title: '', email: '', phone: '', location: '', website: '', linkedin: '', github: '' },
  summary: '',
  experience: [],
  education: [],
  skills: [],
  projects: []
};

let atsData = {
  score: 0,
  summary: '',
  categories: {
    formatting: { score: 0, feedback: [] },
    impact: { score: 0, feedback: [] },
    keywords: { score: 0, feedback: [] }
  }
};

let activeTemplate = 'original';

// DOM Elements
const landingPage = document.getElementById('landing-page');
const appWorkspace = document.getElementById('app-workspace');
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const apiWarningBanner = document.getElementById('api-warning-banner');

const loadingOverlay = document.getElementById('loading-overlay');
const loadingTitle = document.getElementById('loading-title');
const loadingSubtitle = document.getElementById('loading-subtitle');

const tabAts = document.getElementById('tab-ats');
const tabEditor = document.getElementById('tab-editor');
const contentAts = document.getElementById('content-ats');
const contentEditor = document.getElementById('content-editor');

const templateSelect = document.getElementById('template-select');
const btnDownloadPdf = document.getElementById('btn-download-pdf');
const btnBackLanding = document.getElementById('btn-back-landing');
const resumePreviewSheet = document.getElementById('resume-preview-sheet');

// Initial Setup & Listeners
document.addEventListener('DOMContentLoaded', () => {
  setupDragAndDrop();
  setupTabControls();
  setupTemplateControls();
  setupEditorListeners();
  setupAccordionControls();
});

// ==========================================================================
// 1. Drag & Drop File Handlers
// ==========================================================================
function setupDragAndDrop() {
  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.add('drop-zone-active');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropZone.classList.remove('drop-zone-active');
    }, false);
  });

  dropZone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length) handleFile(files[0]);
  });

  fileInput.addEventListener('change', (e) => {
    if (fileInput.files.length) handleFile(fileInput.files[0]);
  });
}

function handleFile(file) {
  if (file.type !== 'application/pdf') {
    alert('Please upload a PDF file.');
    return;
  }
  
  showLoader('Loading Resume...', 'Reading file bytes');
  hideWarningBanner();

  const reader = new FileReader();
  reader.onload = function(e) {
    const typedarray = new Uint8Array(e.target.result);
    
    // Revoke previous URL to prevent memory leaks
    if (window.uploadedPdfBlobUrl) {
      URL.revokeObjectURL(window.uploadedPdfBlobUrl);
    }
    const blob = new Blob([typedarray], { type: 'application/pdf' });
    window.uploadedPdfBlobUrl = URL.createObjectURL(blob);

    extractTextFromPdf(typedarray);
  };
  reader.onerror = function() {
    hideLoader();
    alert('Failed to read resume file.');
  };
  reader.readAsArrayBuffer(file);
}

// ==========================================================================
// 2. PDF.js Client-Side Text Extraction
// ==========================================================================
async function extractTextFromPdf(pdfData) {
  showLoader('Extracting Content...', 'Reading document pages layout');
  try {
    const loadingTask = pdfjsLib.getDocument({ data: pdfData });
    const pdf = await loadingTask.promise;
    
    // Store globally for canvas rendering
    window.uploadedPdfDoc = pdf;
    
    let fullText = '';
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map(item => item.str).join(' ');
      fullText += pageText + '\n';
    }

    if (!fullText.trim()) {
      throw new Error('No readable text found in PDF. The document might be scanned/an image.');
    }
    
    // Save original text in state
    resumeData.originalText = fullText;
    
    // Process text through Gemini API
    analyzeAndParseResume(fullText);

  } catch (error) {
    hideLoader();
    console.error('PDF.js Error:', error);
    alert('Failed to parse PDF content: ' + error.message);
  }
}

// ==========================================================================
// 3. API Communication (Handshake with Gemini backend proxy)
// ==========================================================================
async function analyzeAndParseResume(resumeText) {
  showLoader('Analyzing ATS Match...', 'Running keyword matching and readability review');
  
  try {
    // 1. Fetch ATS Scan Recommendations
    const scanResponse = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: resumeText })
    });
    
    const scanData = await scanResponse.json();
    if (scanData.error) {
      throw new Error(scanData.error);
    }
    atsData = scanData;

    // 2. Fetch Structured Resume Data
    showLoader('Parsing Information...', 'Mapping sections into professional schema');
    const parseResponse = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: resumeText })
    });
    
    const parsedData = await parseResponse.json();
    if (parsedData.error) {
      throw new Error(parsedData.error);
    }
    
    resumeData = mergeDefaultData(parsedData);
    
    // UI Update & Transition
    populateEditorFields();
    renderAtsInsights();
    renderPreview();
    
    hideLoader();
    transitionToWorkspace();

  } catch (error) {
    hideLoader();
    console.error('API Error:', error);
    if (error.message.includes('API key is not configured')) {
      showWarningBanner(error.message);
    } else {
      alert('Error analyzing resume: ' + error.message);
    }
  }
}

function mergeDefaultData(data) {
  const merged = data || {};
  const p = merged.personalInfo || {};
  
  // Robust mappings for personalInfo fields to prevent data loss from alternative API keys
  const name = p.name || p.fullName || p.fullName || p.fullname || p.full_name || merged.name || merged.fullName || '';
  const title = p.title || p.position || p.headline || p.role || merged.title || '';
  const email = p.email || p.emailAddress || p.email_address || '';
  const phone = p.phone || p.phoneNumber || p.phone_number || '';
  const location = p.location || p.address || p.city || '';
  const website = p.website || p.web || p.portfolio || p.site || '';
  const linkedin = p.linkedin || p.linkedIn || '';
  const github = p.github || p.gitHub || '';
  
  return {
    personalInfo: { name, title, email, phone, location, website, linkedin, github },
    summary: merged.summary || merged.objective || merged.profile || '',
    experience: (merged.experience || merged.workHistory || merged.work || []).map(exp => ({
      company: exp.company || exp.employer || exp.organization || '',
      position: exp.position || exp.role || exp.title || '',
      location: exp.location || '',
      startDate: exp.startDate || exp.start || '',
      endDate: exp.endDate || exp.end || '',
      description: Array.isArray(exp.description) ? exp.description : 
                   (exp.bulletPoints ? exp.bulletPoints : [exp.description || ''])
    })),
    education: (merged.education || merged.edu || []).map(edu => ({
      institution: edu.institution || edu.school || edu.university || '',
      degree: edu.degree || edu.major || edu.qualification || '',
      location: edu.location || '',
      startDate: edu.startDate || edu.start || '',
      endDate: edu.endDate || edu.end || ''
    })),
    skills: Array.isArray(merged.skills) ? merged.skills : 
            (typeof merged.skills === 'string' ? merged.skills.split(',').map(s => s.trim()) : []),
    projects: (merged.projects || merged.personalProjects || []).map(proj => ({
      name: proj.name || proj.title || '',
      description: proj.description || '',
      technologies: Array.isArray(proj.technologies) ? proj.technologies : 
                    (typeof proj.technologies === 'string' ? proj.technologies.split(',').map(t => t.trim()) : []),
      url: proj.url || proj.link || ''
    })),
    originalText: merged.originalText || resumeData.originalText || ''
  };
}

// ==========================================================================
// 4. Editor Field Mapping & Dynamic Lists
// ==========================================================================
function populateEditorFields() {
  // Personal Info
  document.getElementById('edit-name').value = resumeData.personalInfo.name;
  document.getElementById('edit-title').value = resumeData.personalInfo.title;
  document.getElementById('edit-email').value = resumeData.personalInfo.email;
  document.getElementById('edit-phone').value = resumeData.personalInfo.phone;
  document.getElementById('edit-location').value = resumeData.personalInfo.location;
  document.getElementById('edit-website').value = resumeData.personalInfo.website;
  document.getElementById('edit-linkedin').value = resumeData.personalInfo.linkedin;
  document.getElementById('edit-github').value = resumeData.personalInfo.github;

  // Summary & Skills
  document.getElementById('edit-summary').value = resumeData.summary;
  document.getElementById('edit-skills').value = resumeData.skills.join(', ');

  // Render lists
  renderExperienceList();
  renderEducationList();
  renderProjectsList();
}

function renderExperienceList() {
  const container = document.getElementById('experience-list');
  container.innerHTML = '';

  resumeData.experience.forEach((exp, expIdx) => {
    const itemCard = document.createElement('div');
    itemCard.className = 'dynamic-item-card';
    itemCard.innerHTML = `
      <button class="btn-remove-item" onclick="removeExperience(${expIdx})">×</button>
      <h5>Role #${expIdx + 1}</h5>
      <div class="form-row">
        <div class="form-group">
          <label>Company</label>
          <input type="text" value="${exp.company}" oninput="updateExperienceField(${expIdx}, 'company', this.value)">
        </div>
        <div class="form-group">
          <label>Job Title</label>
          <input type="text" value="${exp.position}" oninput="updateExperienceField(${expIdx}, 'position', this.value)">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Location</label>
          <input type="text" value="${exp.location}" oninput="updateExperienceField(${expIdx}, 'location', this.value)">
        </div>
        <div class="form-group">
          <label>Start - End Date</label>
          <input type="text" value="${exp.startDate} - ${exp.endDate}" oninput="updateExperienceDates(${expIdx}, this.value)">
        </div>
      </div>
      <div class="form-group">
        <label>Description Bullets</label>
        <div class="bullet-points-container" id="bullets-exp-${expIdx}"></div>
        <button class="btn-add-bullet" onclick="addExperienceBullet(${expIdx})">+ Add Bullet Point</button>
      </div>
    `;
    container.appendChild(itemCard);
    renderExperienceBullets(expIdx);
  });
}

function renderExperienceBullets(expIdx) {
  const container = document.getElementById(`bullets-exp-${expIdx}`);
  container.innerHTML = '';
  
  const exp = resumeData.experience[expIdx];
  exp.description.forEach((bullet, bIdx) => {
    const bulletRow = document.createElement('div');
    bulletRow.className = 'bullet-row';
    bulletRow.innerHTML = `
      <input type="text" value="${bullet}" oninput="updateExperienceBullet(${expIdx}, ${bIdx}, this.value)">
      <button class="btn-remove-bullet" onclick="removeExperienceBullet(${expIdx}, ${bIdx})">×</button>
    `;
    container.appendChild(bulletRow);
  });
}

function renderEducationList() {
  const container = document.getElementById('education-list');
  container.innerHTML = '';

  resumeData.education.forEach((edu, eduIdx) => {
    const itemCard = document.createElement('div');
    itemCard.className = 'dynamic-item-card';
    itemCard.innerHTML = `
      <button class="btn-remove-item" onclick="removeEducation(${eduIdx})">×</button>
      <h5>Education #${eduIdx + 1}</h5>
      <div class="form-group">
        <label>Institution</label>
        <input type="text" value="${edu.institution}" oninput="updateEducationField(${eduIdx}, 'institution', this.value)">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Degree & Major</label>
          <input type="text" value="${edu.degree}" oninput="updateEducationField(${eduIdx}, 'degree', this.value)">
        </div>
        <div class="form-group">
          <label>Dates (Start - End)</label>
          <input type="text" value="${edu.startDate} - ${edu.endDate}" oninput="updateEducationDates(${eduIdx}, this.value)">
        </div>
      </div>
    `;
    container.appendChild(itemCard);
  });
}

function renderProjectsList() {
  const container = document.getElementById('projects-list');
  container.innerHTML = '';

  resumeData.projects.forEach((proj, projIdx) => {
    const itemCard = document.createElement('div');
    itemCard.className = 'dynamic-item-card';
    itemCard.innerHTML = `
      <button class="btn-remove-item" onclick="removeProject(${projIdx})">×</button>
      <h5>Project #${projIdx + 1}</h5>
      <div class="form-row">
        <div class="form-group">
          <label>Project Name</label>
          <input type="text" value="${proj.name}" oninput="updateProjectField(${projIdx}, 'name', this.value)">
        </div>
        <div class="form-group">
          <label>Link / URL</label>
          <input type="text" value="${proj.url}" oninput="updateProjectField(${projIdx}, 'url', this.value)">
        </div>
      </div>
      <div class="form-group">
        <label>Technologies (Comma Separated)</label>
        <input type="text" value="${proj.technologies.join(', ')}" oninput="updateProjectTechnologies(${projIdx}, this.value)">
      </div>
      <div class="form-group">
        <label>Description</label>
        <textarea rows="2" oninput="updateProjectField(${projIdx}, 'description', this.value)">${proj.description}</textarea>
      </div>
    `;
    container.appendChild(itemCard);
  });
}

// Global methods for dynamic addition/removal (attached to window scope for inline onclicks)
window.removeExperience = (idx) => {
  resumeData.experience.splice(idx, 1);
  renderExperienceList();
  renderPreview();
};

window.addExperienceBullet = (expIdx) => {
  resumeData.experience[expIdx].description.push('');
  renderExperienceBullets(expIdx);
  renderPreview();
};

window.updateExperienceBullet = (expIdx, bIdx, val) => {
  resumeData.experience[expIdx].description[bIdx] = val;
  renderPreview();
};

window.removeExperienceBullet = (expIdx, bIdx) => {
  resumeData.experience[expIdx].description.splice(bIdx, 1);
  renderExperienceBullets(expIdx);
  renderPreview();
};

window.updateExperienceField = (idx, field, val) => {
  resumeData.experience[idx][field] = val;
  renderPreview();
};

window.updateExperienceDates = (idx, val) => {
  const dates = val.split('-');
  resumeData.experience[idx].startDate = dates[0] ? dates[0].trim() : '';
  resumeData.experience[idx].endDate = dates[1] ? dates[1].trim() : '';
  renderPreview();
};

window.removeEducation = (idx) => {
  resumeData.education.splice(idx, 1);
  renderEducationList();
  renderPreview();
};

window.updateEducationField = (idx, field, val) => {
  resumeData.education[idx][field] = val;
  renderPreview();
};

window.updateEducationDates = (idx, val) => {
  const dates = val.split('-');
  resumeData.education[idx].startDate = dates[0] ? dates[0].trim() : '';
  resumeData.education[idx].endDate = dates[1] ? dates[1].trim() : '';
  renderPreview();
};

window.removeProject = (idx) => {
  resumeData.projects.splice(idx, 1);
  renderProjectsList();
  renderPreview();
};

window.updateProjectField = (idx, field, val) => {
  resumeData.projects[idx][field] = val;
  renderPreview();
};

window.updateProjectTechnologies = (idx, val) => {
  resumeData.projects[idx].technologies = val.split(',').map(t => t.trim()).filter(Boolean);
  renderPreview();
};

// ==========================================================================
// 5. Editor Realtime Sync Input Listeners
// ==========================================================================
function setupEditorListeners() {
  // Text Inputs Syncing
  const personalFields = ['name', 'title', 'email', 'phone', 'location', 'website', 'linkedin', 'github'];
  personalFields.forEach(field => {
    document.getElementById(`edit-${field}`).addEventListener('input', (e) => {
      resumeData.personalInfo[field] = e.target.value;
      renderPreview();
    });
  });

  document.getElementById('edit-summary').addEventListener('input', (e) => {
    resumeData.summary = e.target.value;
    renderPreview();
  });

  document.getElementById('edit-skills').addEventListener('input', (e) => {
    resumeData.skills = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
    renderPreview();
  });

  // Adding new items
  document.getElementById('btn-add-experience').addEventListener('click', () => {
    resumeData.experience.push({ company: '', position: '', location: '', startDate: '', endDate: '', description: [''] });
    renderExperienceList();
    renderPreview();
  });

  document.getElementById('btn-add-education').addEventListener('click', () => {
    resumeData.education.push({ institution: '', degree: '', location: '', startDate: '', endDate: '' });
    renderEducationList();
    renderPreview();
  });

  document.getElementById('btn-add-project').addEventListener('click', () => {
    resumeData.projects.push({ name: '', description: '', technologies: [], url: '' });
    renderProjectsList();
    renderPreview();
  });
}

// ==========================================================================
// 6. ATS Insights Renderer
// ==========================================================================
function renderAtsInsights() {
  // Score gauge ring adjustment
  const progressRing = document.getElementById('ring-progress');
  const scoreValue = document.getElementById('ats-score-value');
  const scoreLabel = document.getElementById('ats-score-label');
  
  const score = atsData.score;
  scoreValue.innerText = score;
  
  // Calculate SVG circle dashoffset
  const radius = 15.9155;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  progressRing.style.strokeDasharray = `${circumference} ${circumference}`;
  progressRing.style.strokeDashoffset = offset;

  // Apply visual colors
  progressRing.removeAttribute('class');
  progressRing.classList.add('ring-progress');
  scoreValue.removeAttribute('class');

  if (score >= 80) {
    progressRing.classList.add('score-high-stroke');
    scoreValue.classList.add('score-high-color');
    scoreLabel.innerText = 'Good Match';
  } else if (score >= 55) {
    progressRing.classList.add('score-medium-stroke');
    scoreValue.classList.add('score-medium-color');
    scoreLabel.innerText = 'Needs Optimization';
  } else {
    progressRing.classList.add('score-low-stroke');
    scoreValue.classList.add('score-low-color');
    scoreLabel.innerText = 'Poor Match';
  }

  // Summary Text
  document.getElementById('ats-summary').innerText = atsData.summary;

  // Detail lists
  renderCategoryFeedback('formatting', atsData.categories.formatting);
  renderCategoryFeedback('impact', atsData.categories.impact);
  renderCategoryFeedback('keywords', atsData.categories.keywords);
}

function renderCategoryFeedback(catKey, catData) {
  const badge = document.getElementById(`score-${catKey}`);
  const list = document.getElementById(`list-${catKey}`);
  
  badge.innerText = `${catData.score}%`;
  badge.removeAttribute('class');
  badge.classList.add('category-badge');

  if (catData.score >= 80) badge.classList.add('score-high');
  else if (catData.score >= 55) badge.classList.add('score-medium');
  else badge.classList.add('score-low');

  list.innerHTML = '';
  catData.feedback.forEach(point => {
    const li = document.createElement('li');
    li.innerText = point;
    list.appendChild(li);
  });
}

// ==========================================================================
// 7. Dynamic Resume Template Renderer
// ==========================================================================
async function renderOriginalPdfPages() {
  resumePreviewSheet.innerHTML = '<div style="display:flex; justify-content:center; align-items:center; height:100%; color:var(--text-inverse); font-family:var(--font-display); font-weight:500;">Rendering original layout...</div>';
  
  if (!window.uploadedPdfDoc) {
    resumePreviewSheet.innerHTML = '<div class="preview-placeholder-text">No uploaded PDF found. Please upload a file.</div>';
    return;
  }
  
  try {
    const pdf = window.uploadedPdfDoc;
    resumePreviewSheet.innerHTML = ''; // Clear text
    
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      
      const canvas = document.createElement('canvas');
      canvas.className = 'pdf-page-canvas';
      resumePreviewSheet.appendChild(canvas);
      
      const context = canvas.getContext('2d');
      
      // High-resolution scale to keep text crisp
      const viewport = page.getViewport({ scale: 1.5 });
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      
      const renderContext = {
        canvasContext: context,
        viewport: viewport
      };
      
      await page.render(renderContext).promise;
    }
  } catch (err) {
    console.error('Error rendering original PDF:', err);
    resumePreviewSheet.innerHTML = '<div class="preview-placeholder-text">Failed to render preview: ' + err.message + '</div>';
  }
}

function renderPreview() {
  resumePreviewSheet.removeAttribute('class');
  resumePreviewSheet.classList.add('resume-sheet', `${activeTemplate}-template`);

  if (activeTemplate === 'original') {
    renderOriginalPdfPages();
    return;
  }

  switch (activeTemplate) {
    case 'classic':
      resumePreviewSheet.innerHTML = buildClassicHTML();
      break;
    case 'minimalist':
      resumePreviewSheet.innerHTML = buildMinimalistHTML();
      break;
    case 'tech':
      resumePreviewSheet.innerHTML = buildTechHTML();
      break;
    case 'creative':
      resumePreviewSheet.innerHTML = buildCreativeHTML();
      break;
  }
}

function buildClassicHTML() {
  const p = resumeData.personalInfo;
  
  // Bullets lists for contact info
  const contactParts = [];
  if (p.email) contactParts.push(`<span>${p.email}</span>`);
  if (p.phone) contactParts.push(`<span>${p.phone}</span>`);
  if (p.location) contactParts.push(`<span>${p.location}</span>`);
  if (p.website) contactParts.push(`<span>${p.website}</span>`);
  if (p.linkedin) contactParts.push(`<span>${p.linkedin}</span>`);
  if (p.github) contactParts.push(`<span>${p.github}</span>`);

  return `
    <h1>${p.name || 'Your Name'}</h1>
    <div class="resume-title">${p.title || 'Professional Title'}</div>
    <div class="contact-info">
      ${contactParts.join('')}
    </div>

    ${resumeData.summary ? `
      <div class="section-header">Professional Summary</div>
      <p class="summary-text">${resumeData.summary}</p>
    ` : ''}

    ${resumeData.experience.length ? `
      <div class="section-header">Experience</div>
      ${resumeData.experience.map(exp => `
        <div class="item-header">
          <span>${exp.company || 'Company'}</span>
          <span>${exp.location || ''}</span>
        </div>
        <div class="item-subheader">
          <span>${exp.position || 'Position'}</span>
          <span>${exp.startDate && exp.endDate ? `${exp.startDate} – ${exp.endDate}` : ''}</span>
        </div>
        <ul class="item-list">
          ${exp.description.map(bullet => bullet.trim() ? `<li>${bullet}</li>` : '').join('')}
        </ul>
      `).join('')}
    ` : ''}

    ${resumeData.education.length ? `
      <div class="section-header">Education</div>
      ${resumeData.education.map(edu => `
        <div class="item-header">
          <span>${edu.institution || 'School'}</span>
          <span>${edu.location || ''}</span>
        </div>
        <div class="item-subheader">
          <span>${edu.degree || 'Degree'}</span>
          <span>${edu.startDate && edu.endDate ? `${edu.startDate} – ${edu.endDate}` : ''}</span>
        </div>
      `).join('')}
    ` : ''}

    ${resumeData.projects.length ? `
      <div class="section-header">Projects</div>
      ${resumeData.projects.map(proj => `
        <div class="item-header">
          <span>${proj.name || 'Project Name'}</span>
          <span>${proj.url ? `<a href="${proj.url}" target="_blank">${proj.url}</a>` : ''}</span>
        </div>
        ${proj.technologies.length ? `<div class="item-subheader"><span>Technologies: ${proj.technologies.join(', ')}</span></div>` : ''}
        <ul class="item-list">
          <li>${proj.description}</li>
        </ul>
      `).join('')}
    ` : ''}

    ${resumeData.skills.length ? `
      <div class="section-header">Skills</div>
      <p class="skills-list-text">${resumeData.skills.join(', ')}</p>
    ` : ''}
  `;
}

function buildMinimalistHTML() {
  const p = resumeData.personalInfo;
  
  return `
    <aside class="sidebar">
      <div class="sidebar-header">
        <h1>${p.name || 'Your Name'}</h1>
        <div class="resume-title">${p.title || 'Professional Title'}</div>
      </div>

      <div class="contact-info">
        ${p.email ? `<div class="contact-item"><span class="contact-label">Email</span><span>${p.email}</span></div>` : ''}
        ${p.phone ? `<div class="contact-item"><span class="contact-label">Phone</span><span>${p.phone}</span></div>` : ''}
        ${p.location ? `<div class="contact-item"><span class="contact-label">Location</span><span>${p.location}</span></div>` : ''}
        ${p.website ? `<div class="contact-item"><span class="contact-label">Website</span><span>${p.website}</span></div>` : ''}
        ${p.linkedin ? `<div class="contact-item"><span class="contact-label">LinkedIn</span><span>${p.linkedin}</span></div>` : ''}
        ${p.github ? `<div class="contact-item"><span class="contact-label">GitHub</span><span>${p.github}</span></div>` : ''}
      </div>

      ${resumeData.skills.length ? `
        <div>
          <div class="sidebar-section-title">Skills</div>
          <div class="skills-container">
            ${resumeData.skills.map(s => `<span class="skill-tag">${s}</span>`).join('')}
          </div>
        </div>
      ` : ''}

      ${resumeData.education.length ? `
        <div>
          <div class="sidebar-section-title">Education</div>
          ${resumeData.education.map(edu => `
            <div style="margin-bottom: 8pt;">
              <div style="font-weight:700; font-size:8.5pt;">${edu.institution}</div>
              <div style="font-size:8pt; color:#4a5568;">${edu.degree}</div>
              <div style="font-size:7.5pt; color:#a0aec0;">${edu.startDate} – ${edu.endDate}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </aside>

    <main class="main-content">
      ${resumeData.summary ? `
        <div class="section-header">Summary</div>
        <p class="summary-text">${resumeData.summary}</p>
      ` : ''}

      ${resumeData.experience.length ? `
        <div class="section-header">Experience</div>
        ${resumeData.experience.map(exp => `
          <div style="margin-bottom: 10pt;">
            <div class="item-header">
              <span>${exp.company}</span>
              <span style="font-weight:500; font-size:8pt; color:#718096;">${exp.location}</span>
            </div>
            <div class="item-subheader">
              <span>${exp.position}</span>
              <span>${exp.startDate} – ${exp.endDate}</span>
            </div>
            <ul class="item-list">
              ${exp.description.map(b => b.trim() ? `<li>${b}</li>` : '').join('')}
            </ul>
          </div>
        `).join('')}
      ` : ''}

      ${resumeData.projects.length ? `
        <div class="section-header">Projects</div>
        ${resumeData.projects.map(proj => `
          <div style="margin-bottom: 8pt;">
            <div class="item-header">
              <span>${proj.name}</span>
              <span style="font-weight:500; font-size:8pt; color:#718096;">${proj.url ? 'Link' : ''}</span>
            </div>
            <ul class="item-list" style="margin-top: 2pt;">
              <li>${proj.description}</li>
            </ul>
          </div>
        `).join('')}
      ` : ''}
    </main>
  `;
}

function buildTechHTML() {
  const p = resumeData.personalInfo;
  
  return `
    <h1>${p.name || 'Your Name'}</h1>
    <div class="resume-title">&lt; ${p.title || 'Professional Title'} &gt;</div>
    
    <div class="contact-info">
      ${p.email ? `<div class="contact-item">email: ${p.email}</div>` : ''}
      ${p.phone ? `<div class="contact-item">phone: ${p.phone}</div>` : ''}
      ${p.location ? `<div class="contact-item">loc: ${p.location}</div>` : ''}
      ${p.website ? `<div class="contact-item">web: ${p.website}</div>` : ''}
      ${p.linkedin ? `<div class="contact-item">linkedin: ${p.linkedin}</div>` : ''}
      ${p.github ? `<div class="contact-item">github: ${p.github}</div>` : ''}
    </div>

    ${resumeData.summary ? `
      <div class="section-header">profile</div>
      <p class="summary-text">${resumeData.summary}</p>
    ` : ''}

    ${resumeData.skills.length ? `
      <div class="section-header">skills</div>
      <div class="tech-skills-grid" style="margin-bottom: 12pt;">
        ${resumeData.skills.map(s => `<span class="tech-tag">${s}</span>`).join('')}
      </div>
    ` : ''}

    ${resumeData.experience.length ? `
      <div class="section-header">experience</div>
      ${resumeData.experience.map(exp => `
        <div style="margin-bottom: 10pt;">
          <div class="item-header">
            <span>${exp.company} // ${exp.location}</span>
            <span>${exp.startDate} - ${exp.endDate}</span>
          </div>
          <div class="item-subheader">
            <span>${exp.position}</span>
          </div>
          <ul class="item-list">
            ${exp.description.map(b => b.trim() ? `<li>* ${b}</li>` : '').join('')}
          </ul>
        </div>
      `).join('')}
    ` : ''}

    ${resumeData.projects.length ? `
      <div class="section-header">projects</div>
      ${resumeData.projects.map(proj => `
        <div style="margin-bottom: 8pt;">
          <div class="item-header">
            <span>${proj.name}</span>
            <span>${proj.url}</span>
          </div>
          ${proj.technologies.length ? `<div style="font-size: 8pt; color:#10b981; font-family:'JetBrains Mono'; margin-top:2px;">[ ${proj.technologies.join(' ][ ')} ]</div>` : ''}
          <ul class="item-list" style="margin-top: 3px;">
            <li>${proj.description}</li>
          </ul>
        </div>
      `).join('')}
    ` : ''}

    ${resumeData.education.length ? `
      <div class="section-header">education</div>
      ${resumeData.education.map(edu => `
        <div style="margin-bottom: 8pt;">
          <div class="item-header">
            <span>${edu.institution}</span>
            <span>${edu.startDate} - ${edu.endDate}</span>
          </div>
          <div class="item-subheader">
            <span>${edu.degree} (${edu.location})</span>
          </div>
        </div>
      `).join('')}
    ` : ''}
  `;
}

function buildCreativeHTML() {
  const p = resumeData.personalInfo;
  
  return `
    <div class="header-banner">
      <h1>${p.name || 'Your Name'}</h1>
      <div class="resume-title">${p.title || 'Professional Title'}</div>
      <div class="contact-info">
        ${p.email ? `<div class="contact-item"><span>✉</span> ${p.email}</div>` : ''}
        ${p.phone ? `<div class="contact-item"><span>☎</span> ${p.phone}</div>` : ''}
        ${p.location ? `<div class="contact-item"><span>📍</span> ${p.location}</div>` : ''}
        ${p.website ? `<div class="contact-item"><span>🌐</span> ${p.website}</div>` : ''}
        ${p.linkedin ? `<div class="contact-item"><span>in</span> ${p.linkedin}</div>` : ''}
        ${p.github ? `<div class="contact-item"><span>git</span> ${p.github}</div>` : ''}
      </div>
    </div>

    <div class="content-body">
      <div class="col-left">
        ${resumeData.summary ? `
          <div class="section-header">About Me</div>
          <p class="summary-text">${resumeData.summary}</p>
        ` : ''}

        ${resumeData.experience.length ? `
          <div class="section-header">Experience</div>
          <div class="timeline">
            ${resumeData.experience.map(exp => `
              <div class="timeline-item">
                <div class="item-header">${exp.company} (${exp.location})</div>
                <div class="item-subheader">${exp.position} // ${exp.startDate} – ${exp.endDate}</div>
                <ul class="item-list">
                  ${exp.description.map(b => b.trim() ? `<li>${b}</li>` : '').join('')}
                </ul>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="col-right">
        ${resumeData.skills.length ? `
          <div class="section-header">Expertise</div>
          <div class="creative-skills-container" style="margin-bottom: 14pt;">
            ${resumeData.skills.map(s => `<span class="skill-pill">${s}</span>`).join('')}
          </div>
        ` : ''}

        ${resumeData.education.length ? `
          <div class="section-header">Education</div>
          ${resumeData.education.map(edu => `
            <div style="margin-bottom: 8pt;">
              <div style="font-weight:700; color:#1e1b4b; font-size:9pt;">${edu.institution}</div>
              <div style="font-size:8pt; color:#6b7280;">${edu.degree}</div>
              <div style="font-size:8pt; color:#a78bfa; font-weight:500;">${edu.startDate} – ${edu.endDate}</div>
            </div>
          `).join('')}
        ` : ''}

        ${resumeData.projects.length ? `
          <div class="section-header">Projects</div>
          ${resumeData.projects.map(proj => `
            <div class="project-card">
              <div class="project-title">${proj.name}</div>
              <div class="project-desc">${proj.description}</div>
            </div>
          `).join('')}
        ` : ''}
      </div>
    </div>
  `;
}

// ==========================================================================
// 8. Printable Searchable PDF Generation
// ==========================================================================
function downloadResumeAsPdf() {
  // If active template is original, download the original file directly
  if (activeTemplate === 'original') {
    if (window.uploadedPdfBlobUrl) {
      const link = document.createElement('a');
      link.href = window.uploadedPdfBlobUrl;
      link.download = (resumeData.personalInfo.name || 'Resume') + '_Original.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }
  }

  const printIframe = document.getElementById('print-iframe');
  const iframeDoc = printIframe.contentDocument || printIframe.contentWindow.document;
  
  // Setup standard print DOM structure inside iframe
  iframeDoc.open();
  iframeDoc.write(`
    <html>
      <head>
        <title>${resumeData.personalInfo.name || 'Resume'}_ResumeAI</title>
        <!-- Import same Fonts -->
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@300;400;500;600;700;800&family=Playfair+Display:ital,wght@0,400..700;1,400..700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
        <!-- Import Template styles -->
        <link rel="stylesheet" href="css/templates.css">
        <style>
          body {
            margin: 0;
            padding: 0;
            background: white;
          }
        </style>
      </head>
      <body>
        <div class="resume-sheet ${activeTemplate}-template">
          ${resumePreviewSheet.innerHTML}
        </div>
      </body>
    </html>
  `);
  iframeDoc.close();

  // Wait brief moment for fonts and layouts to evaluate inside frame, then call native print dialog
  setTimeout(() => {
    printIframe.contentWindow.focus();
    printIframe.contentWindow.print();
  }, 500);
}

// ==========================================================================
// 9. UI Navigation & Loader Controls
// ==========================================================================
function setupTabControls() {
  tabAts.addEventListener('click', () => {
    tabAts.classList.add('tab-active');
    tabEditor.classList.remove('tab-active');
    contentAts.classList.remove('pane-hidden');
    contentAts.classList.add('pane-active');
    contentEditor.classList.add('pane-hidden');
    contentEditor.classList.remove('pane-active');
  });

  tabEditor.addEventListener('click', () => {
    tabEditor.classList.add('tab-active');
    tabAts.classList.remove('tab-active');
    contentEditor.classList.remove('pane-hidden');
    contentEditor.classList.add('pane-active');
    contentAts.classList.add('pane-hidden');
    contentAts.classList.remove('pane-active');
  });
}

function setupTemplateControls() {
  templateSelect.addEventListener('change', (e) => {
    activeTemplate = e.target.value;
    renderPreview();
  });

  btnDownloadPdf.addEventListener('click', downloadResumeAsPdf);

  btnBackLanding.addEventListener('click', () => {
    appWorkspace.classList.add('view-hidden');
    appWorkspace.classList.remove('view-active');
    landingPage.classList.remove('view-hidden');
    landingPage.classList.add('view-active');
    fileInput.value = ''; // Clear file input
  });
}

function setupAccordionControls() {
  document.querySelectorAll('.accordion-header').forEach(header => {
    header.addEventListener('click', () => {
      const item = header.parentElement;
      const wasExpanded = item.classList.contains('item-expanded');
      
      // Collapse others (optional, for accordion behavior)
      document.querySelectorAll('.accordion-item').forEach(i => {
        i.classList.remove('item-expanded');
      });

      if (!wasExpanded) {
        item.classList.add('item-expanded');
      }
    });
  });
}

function showLoader(title, subtitle) {
  loadingTitle.innerText = title;
  loadingSubtitle.innerText = subtitle;
  loadingOverlay.classList.remove('hidden');
}

function hideLoader() {
  loadingOverlay.classList.add('hidden');
}

function transitionToWorkspace() {
  landingPage.classList.add('view-hidden');
  landingPage.classList.remove('view-active');
  appWorkspace.classList.remove('view-hidden');
  appWorkspace.classList.add('view-active');
}

function showWarningBanner(msg) {
  apiWarningBanner.querySelector('.banner-text').innerText = msg;
  apiWarningBanner.classList.remove('hidden');
}

function hideWarningBanner() {
  apiWarningBanner.classList.add('hidden');
}
