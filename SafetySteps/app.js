const SafetyApp = (() => {
  const IS_SERVER_MODE = window.location.protocol.startsWith('http');
  const STORAGE_KEYS = {
    token: 'safetysteps_auth_token_v1',
    contacts: 'safetysteps_contacts_v1',
    tipsReviewed: 'safetysteps_tips_reviewed_v1',
    quizResult: 'safetysteps_quiz_result_v1',
    locationCheckin: 'safetysteps_location_checkin_v1'
  };

  const DEFAULT_CONTACTS = [
    { id: 'c1', name: 'Campus Security Dispatch', role: '24/7 Campus Patrol & Escort', phone: '555-0199', category: 'Campus', priority: true, color: '#e11d48' },
    { id: 'c2', name: 'National Emergency Services', role: 'Police, Fire & Ambulance', phone: '112 / 911', category: 'Emergency', priority: true, color: '#dc2626' },
    { id: 'c3', name: 'Student Health & Medical Clinic', role: 'On-Campus Triage & First Aid', phone: '555-0142', category: 'Medical', priority: false, color: '#0891b2' },
    { id: 'c4', name: 'Student Counseling & Crisis Line', role: 'Confidential 24/7 Mental Health Support', phone: '555-0188', category: 'Support', priority: false, color: '#7c3aed' }
  ];

  const NAV_ITEMS = [
    { id: 'home', label: 'Home', href: 'index.html', icon: 'home' },
    { id: 'sos', label: 'SOS Assistant', href: 'sos.html', icon: 'sos', isSos: true },
    { id: 'contacts', label: 'Contacts', href: 'contacts.html', icon: 'contacts' },
    { id: 'tips', label: 'Safety Tips', href: 'tips.html', icon: 'tips' },
    { id: 'location', label: 'My Location', href: 'location.html', icon: 'location' },
    { id: 'quiz', label: 'Safety Quiz', href: 'quiz.html', icon: 'quiz' }
  ];

  let authState = {
    student: null,
    contacts: null,
    reviewedTips: null,
    quizResult: null,
    locationCheckin: null,
    sosLogs: []
  };

  let activeNavId = 'home';

  function getToken() {
    return localStorage.getItem(STORAGE_KEYS.token) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(STORAGE_KEYS.token, token);
    else localStorage.removeItem(STORAGE_KEYS.token);
  }

  function getIconSvg(name, size = 18) {
    const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
    const icons = {
      shield: `<svg ${common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
      home: `<svg ${common}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
      sos: `<svg ${common}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
      contacts: `<svg ${common}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
      tips: `<svg ${common}><path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg>`,
      location: `<svg ${common}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
      quiz: `<svg ${common}><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
      user: `<svg ${common}><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
      arrowRight: `<svg ${common}><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
      arrowLeft: `<svg ${common}><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`
    };
    return icons[name] || icons.shield;
  }

  async function apiRequest(path, options = {}) {
    const token = getToken();
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function applyBundle(bundle) {
    authState.student = bundle.student || null;
    authState.contacts = Array.isArray(bundle.contacts) ? bundle.contacts : null;
    authState.reviewedTips = Array.isArray(bundle.reviewedTips) ? bundle.reviewedTips : null;
    authState.quizResult = bundle.quizResult || null;
    authState.locationCheckin = bundle.locationCheckin || null;
    authState.sosLogs = Array.isArray(bundle.sosLogs) ? bundle.sosLogs : [];
    renderHeaderUserPill();
    window.dispatchEvent(new CustomEvent('safetysteps:updated'));
  }

  function clearBundle() {
    authState = {
      student: null,
      contacts: null,
      reviewedTips: null,
      quizResult: null,
      locationCheckin: null,
      sosLogs: []
    };
    renderHeaderUserPill();
    window.dispatchEvent(new CustomEvent('safetysteps:updated'));
  }

  function ensureAuthModal() {
    if (document.getElementById('student-auth-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'student-auth-modal';
    modal.className = 'auth-modal-backdrop';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
        <div class="auth-modal-head">
          <div>
            <h2 id="auth-modal-title">Student Account</h2>
            <p id="auth-modal-sub">Sign in or register so your safety contacts &amp; progress save to the database.</p>
          </div>
          <button type="button" class="auth-close-btn" id="auth-close-btn" aria-label="Close">&times;</button>
        </div>

        <div id="auth-signed-in-view" hidden>
          <div class="auth-profile-box">
            <strong id="auth-profile-name">Student</strong>
            <span id="auth-profile-meta">ID • Email</span>
          </div>
          <p style="font-size:0.86rem;color:var(--text-muted);margin:12px 0 16px;">
            All your saved contacts, safety tip checkboxes, location check-ins, SOS drills, and quiz results are stored under your student account in SQLite.
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline" id="auth-logout-btn" style="flex:1;color:#be123c;border-color:#fecdd3;">Sign Out / Switch Student</button>
          </div>
        </div>

        <div id="auth-forms-view">
          <div class="auth-tabs">
            <button type="button" class="auth-tab active" data-tab="login">Sign In</button>
            <button type="button" class="auth-tab" data-tab="register">New Student</button>
          </div>

          <div id="auth-error-msg" class="auth-error" hidden></div>

          <form id="login-form" class="form-grid">
            <div class="field">
              <label for="login-id">Student ID or Email</label>
              <input id="login-id" type="text" placeholder="e.g., STU001 or maya@campus.edu" required />
            </div>
            <div class="field">
              <label for="login-pw">Password</label>
              <input id="login-pw" type="password" placeholder="Enter password" required />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Sign In to My Account</button>
            <button type="button" class="btn btn-outline" id="demo-login-btn" style="width:100%;">
              Quick Demo Student (STU001)
            </button>
          </form>

          <form id="register-form" class="form-grid" hidden>
            <div class="field">
              <label for="reg-code">Student ID</label>
              <input id="reg-code" type="text" placeholder="e.g., STU204" required />
            </div>
            <div class="field">
              <label for="reg-name">Full Name</label>
              <input id="reg-name" type="text" placeholder="e.g., Jordan Patel" required />
            </div>
            <div class="field">
              <label for="reg-email">Campus Email</label>
              <input id="reg-email" type="email" placeholder="e.g., jordan@campus.edu" required />
            </div>
            <div class="field">
              <label for="reg-pw">Password (min 4 chars)</label>
              <input id="reg-pw" type="password" minlength="4" placeholder="Create password" required />
            </div>
            <button type="submit" class="btn btn-success" style="width:100%;">Create Student Account</button>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => { modal.hidden = true; };
    document.getElementById('auth-close-btn').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });

    const errBox = document.getElementById('auth-error-msg');
    const showErr = msg => {
      errBox.textContent = msg;
      errBox.hidden = !msg;
    };

    modal.querySelectorAll('.auth-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        showErr('');
        modal.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const isLogin = tab.dataset.tab === 'login';
        document.getElementById('login-form').hidden = !isLogin;
        document.getElementById('register-form').hidden = isLogin;
      });
    });

    document.getElementById('login-form').addEventListener('submit', async e => {
      e.preventDefault();
      showErr('');
      try {
        const bundle = await apiRequest('/api/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier: document.getElementById('login-id').value.trim(),
            password: document.getElementById('login-pw').value
          })
        });
        setToken(bundle.token);
        applyBundle(bundle);
        close();
        showToast(`Welcome back, ${bundle.student.fullName}!`);
      } catch (err) {
        showErr(err.message);
      }
    });

    document.getElementById('demo-login-btn').addEventListener('click', async () => {
      showErr('');
      try {
        const bundle = await apiRequest('/api/login', {
          method: 'POST',
          body: JSON.stringify({ identifier: 'STU001', password: 'student123' })
        });
        setToken(bundle.token);
        applyBundle(bundle);
        close();
        showToast(`Signed in as ${bundle.student.fullName}`);
      } catch (err) {
        showErr(err.message);
      }
    });

    document.getElementById('register-form').addEventListener('submit', async e => {
      e.preventDefault();
      showErr('');
      try {
        const bundle = await apiRequest('/api/register', {
          method: 'POST',
          body: JSON.stringify({
            studentCode: document.getElementById('reg-code').value.trim(),
            fullName: document.getElementById('reg-name').value.trim(),
            email: document.getElementById('reg-email').value.trim(),
            password: document.getElementById('reg-pw').value
          })
        });
        setToken(bundle.token);
        applyBundle(bundle);
        close();
        showToast(`Account created for ${bundle.student.fullName}!`);
      } catch (err) {
        showErr(err.message);
      }
    });

    document.getElementById('auth-logout-btn').addEventListener('click', async () => {
      try {
        await apiRequest('/api/logout', { method: 'POST' });
      } catch (_) {}
      setToken('');
      clearBundle();
      openAuthModal();
      showToast('Signed out. Ready for next student.');
    });
  }

  function openAuthModal() {
    ensureAuthModal();
    const modal = document.getElementById('student-auth-modal');
    const signedView = document.getElementById('auth-signed-in-view');
    const formsView = document.getElementById('auth-forms-view');
    if (authState.student) {
      signedView.hidden = false;
      formsView.hidden = true;
      document.getElementById('auth-profile-name').textContent = authState.student.fullName;
      document.getElementById('auth-profile-meta').textContent = `${authState.student.studentCode} • ${authState.student.email}`;
    } else {
      signedView.hidden = true;
      formsView.hidden = false;
    }
    modal.hidden = false;
  }

  function renderHeaderUserPill() {
    const btn = document.getElementById('student-account-btn');
    if (!btn) return;
    if (authState.student) {
      btn.classList.add('signed-in');
      btn.innerHTML = `${getIconSvg('user', 15)}<span>${authState.student.studentCode}</span>`;
      btn.title = `Signed in as ${authState.student.fullName}`;
    } else {
      btn.classList.remove('signed-in');
      btn.innerHTML = `${getIconSvg('user', 15)}<span>Student Sign In</span>`;
      btn.title = 'Sign in or register student account';
    }
  }

  function renderChrome(activeId) {
    activeNavId = activeId;
    const header = document.getElementById('app-header');
    if (header) {
      const pills = NAV_ITEMS.map(item => {
        const classes = ['nav-pill'];
        if (item.isSos) classes.push('sos-pill');
        if (item.id === activeId) classes.push('active');
        return `<a class="${classes.join(' ')}" href="${item.href}">${getIconSvg(item.icon, 15)}<span>${item.label}</span></a>`;
      }).join('');

      header.className = 'topbar';
      header.innerHTML = `
        <div class="topbar-inner">
          <a href="index.html" class="brand">
            <div class="brand-logo">${getIconSvg('shield', 22)}</div>
            <div>
              <div class="brand-title">SafetySteps</div>
              <div class="brand-sub">Student Safety Companion</div>
            </div>
          </a>
          <nav class="nav-links" aria-label="Primary Navigation">${pills}</nav>
          <button type="button" class="account-pill" id="student-account-btn"></button>
        </div>
      `;
      document.getElementById('student-account-btn').addEventListener('click', openAuthModal);
      renderHeaderUserPill();
    }

    const mobileNav = document.getElementById('mobile-nav');
    if (mobileNav) {
      mobileNav.className = 'mobile-nav';
      mobileNav.innerHTML = NAV_ITEMS.map(item => `
        <a href="${item.href}" class="${item.id === activeId ? 'active' : ''}">
          ${getIconSvg(item.icon, 18)}
          <span>${item.label.split(' ')[0]}</span>
        </a>
      `).join('');
    }

    if (!document.getElementById('app-toast')) {
      const toast = document.createElement('div');
      toast.id = 'app-toast';
      toast.className = 'toast';
      document.body.appendChild(toast);
    }

    ensureAuthModal();
  }

  async function init(activeId) {
    renderChrome(activeId);
    if (!IS_SERVER_MODE || !getToken()) return authState;
    try {
      const bundle = await apiRequest('/api/me');
      applyBundle(bundle);
    } catch (_) {
      setToken('');
      clearBundle();
    }
    return authState;
  }

  let toastTimer;
  function showToast(message) {
    const toast = document.getElementById('app-toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }

  function getStudent() {
    return authState.student;
  }

  function getContacts() {
    if (authState.student && authState.contacts) return authState.contacts;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.contacts);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (_) {}
    localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(DEFAULT_CONTACTS));
    return [...DEFAULT_CONTACTS];
  }

  async function addContact(contact) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest('/api/contacts', {
        method: 'POST',
        body: JSON.stringify(contact)
      });
      applyBundle(bundle);
      return bundle.contacts;
    }
    const list = getContacts();
    list.unshift({ ...contact, id: 'c_' + Date.now() });
    localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(list));
    return list;
  }

  async function toggleContactPriority(id) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest(`/api/contacts/${encodeURIComponent(id)}/toggle`, { method: 'PATCH' });
      applyBundle(bundle);
      return bundle.contacts;
    }
    const list = getContacts().map(c => c.id === id ? { ...c, priority: !c.priority } : c);
    localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(list));
    return list;
  }

  async function deleteContact(id) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest(`/api/contacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      applyBundle(bundle);
      return bundle.contacts;
    }
    const list = getContacts().filter(c => c.id !== id);
    localStorage.setItem(STORAGE_KEYS.contacts, JSON.stringify(list));
    return list;
  }

  function getReviewedTips() {
    if (authState.student && authState.reviewedTips) return authState.reviewedTips;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.tipsReviewed);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  async function toggleReviewedTip(tipId) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest('/api/tips/toggle', {
        method: 'POST',
        body: JSON.stringify({ tipId })
      });
      applyBundle(bundle);
      return bundle.reviewedTips;
    }
    const current = new Set(getReviewedTips());
    if (current.has(tipId)) current.delete(tipId);
    else current.add(tipId);
    const arr = [...current];
    localStorage.setItem(STORAGE_KEYS.tipsReviewed, JSON.stringify(arr));
    return arr;
  }

  function getQuizResult() {
    if (authState.student) return authState.quizResult;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.quizResult);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function saveQuizResult(result) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest('/api/quiz', {
        method: 'POST',
        body: JSON.stringify(result)
      });
      applyBundle(bundle);
      return bundle.quizResult;
    }
    localStorage.setItem(STORAGE_KEYS.quizResult, JSON.stringify(result));
    return result;
  }

  function getLocationCheckin() {
    if (authState.student) return authState.locationCheckin;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.locationCheckin);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function saveLocationCheckin(data) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest('/api/location', {
        method: 'POST',
        body: JSON.stringify(data)
      });
      applyBundle(bundle);
      return bundle.locationCheckin;
    }
    localStorage.setItem(STORAGE_KEYS.locationCheckin, JSON.stringify(data));
    return data;
  }

  async function logSosSimulation(scenario) {
    if (IS_SERVER_MODE && authState.student) {
      const bundle = await apiRequest('/api/sos', {
        method: 'POST',
        body: JSON.stringify({ scenario })
      });
      applyBundle(bundle);
    }
  }

  return {
    init,
    renderChrome,
    openAuthModal,
    getStudent,
    showToast,
    getIconSvg,
    getContacts,
    addContact,
    toggleContactPriority,
    deleteContact,
    getReviewedTips,
    toggleReviewedTip,
    getQuizResult,
    saveQuizResult,
    getLocationCheckin,
    saveLocationCheckin,
    logSosSimulation
  };
})();
