import React, { useState } from 'react';
import { apiFetch, getStoredToken } from '../api';

function calculateExactAge(birthdayStr) {
  if (!birthdayStr) return -1;
  const birthDate = new Date(birthdayStr);
  if (Number.isNaN(birthDate.getTime())) return -1;

  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  return age;
}

export default function AuthForm({ onNavigate, authUser, onAuthSuccess, onLogout }) {
  // Registration form state (SQL + bcrypt + JWT)
  const [regData, setRegData] = useState({
    fullName: '',
    email: '',
    birthday: '',
    preferredMode: '',
    role: 'student',
    password: '',
    confirmPassword: '',
    consent: false
  });
  const [regErrors, setRegErrors] = useState({});
  const [regTouched, setRegTouched] = useState({});
  const [regStatus, setRegStatus] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);

  // Login form state
  const [loginData, setLoginData] = useState({
    email: '',
    password: ''
  });
  const [loginErrors, setLoginErrors] = useState({});
  const [loginStatus, setLoginStatus] = useState(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Protected route verification state (/api/auth/me and /api/auth/users)
  const [profileCheck, setProfileCheck] = useState(null);
  const [usersResult, setUsersResult] = useState(null);
  const [usersError, setUsersError] = useState('');
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);

  const validateRegField = (name, value, currentForm = regData) => {
    switch (name) {
      case 'fullName': {
        const trimmed = String(value).trim();
        if (!trimmed) return 'Full name is required.';
        if (trimmed.length < 2) return 'Full name must be at least 2 characters.';
        return '';
      }
      case 'email': {
        const trimmed = String(value).trim();
        if (!trimmed) return 'University or personal email is required.';
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(trimmed)) return 'Please enter a valid email address (e.g., name@university.edu).';
        return '';
      }
      case 'birthday': {
        if (!value) return 'Date of birth is required.';
        const age = calculateExactAge(value);
        if (age < 0 || age > 120) return 'Please enter a valid past date of birth.';
        if (age < 13) return `Learners must be at least 13 years old to register (calculated age: ${age}).`;
        return '';
      }
      case 'preferredMode': {
        if (!value) return 'Please choose your preferred dyslexia reading support mode.';
        return '';
      }
      case 'password': {
        const str = String(value);
        if (!str) return 'Password is required.';
        if (str.length < 8) return 'Password must be at least 8 characters long.';
        if (!/[A-Z]/.test(str)) return 'Password must include at least 1 uppercase letter (A-Z).';
        if (!/[a-z]/.test(str)) return 'Password must include at least 1 lowercase letter (a-z).';
        if (!/\d/.test(str)) return 'Password must include at least 1 digit (0-9).';
        return '';
      }
      case 'confirmPassword': {
        const str = String(value);
        if (!str) return 'Please confirm your password.';
        if (str !== currentForm.password) return 'Passwords do not match.';
        return '';
      }
      case 'consent': {
        if (!value) return 'You must agree to the Accessibility Privacy & Terms policy.';
        return '';
      }
      default:
        return '';
    }
  };

  const handleRegChange = (e) => {
    const { name, value, type, checked } = e.target;
    const nextValue = type === 'checkbox' ? checked : value;
    const updatedForm = { ...regData, [name]: nextValue };

    setRegData(updatedForm);
    setRegTouched((prev) => ({ ...prev, [name]: true }));

    const err = validateRegField(name, nextValue, updatedForm);
    const nextErrors = { ...regErrors, [name]: err };

    if (name === 'password' && regTouched.confirmPassword) {
      nextErrors.confirmPassword = validateRegField(
        'confirmPassword',
        updatedForm.confirmPassword,
        updatedForm
      );
    }

    setRegErrors(nextErrors);
  };

  const handleRegBlur = (e) => {
    const { name, value, type, checked } = e.target;
    const currentVal = type === 'checkbox' ? checked : value;
    setRegTouched((prev) => ({ ...prev, [name]: true }));
    const err = validateRegField(name, currentVal, regData);
    setRegErrors((prev) => ({ ...prev, [name]: err }));
  };

  const handleRegSubmit = async (e) => {
    e.preventDefault();

    const allFields = [
      'fullName',
      'email',
      'birthday',
      'preferredMode',
      'password',
      'confirmPassword',
      'consent'
    ];

    const newErrors = {};
    const newTouched = {};
    allFields.forEach((field) => {
      newTouched[field] = true;
      newErrors[field] = validateRegField(field, regData[field], regData);
    });

    setRegTouched(newTouched);
    setRegErrors(newErrors);

    const hasError = Object.values(newErrors).some((msg) => msg !== '');
    if (hasError) {
      setRegStatus({
        type: 'error',
        message: 'Registration could not be completed. Please fix the highlighted fields below.'
      });
      return;
    }

    setIsRegistering(true);
    setRegStatus(null);
    try {
      const data = await apiFetch('/auth/register', {
        method: 'POST',
        auth: false,
        body: {
          fullName: regData.fullName.trim(),
          email: regData.email.trim().toLowerCase(),
          birthday: regData.birthday,
          preferredMode: regData.preferredMode,
          role: regData.role,
          password: regData.password
        }
      });

      onAuthSuccess(data.token, data.user);
      setProfileCheck(null);
      setUsersResult(null);
      setUsersError('');
      setRegStatus({
        type: 'success',
        message: `Account created in SQL database for ${data.user.fullName} (role: ${data.user.role})! Password hashed with bcrypt and JWT issued.`
      });
      setRegData({
        fullName: '',
        email: '',
        birthday: '',
        preferredMode: '',
        role: 'student',
        password: '',
        confirmPassword: '',
        consent: false
      });
      setRegTouched({});
      setRegErrors({});
    } catch (err) {
      const isNetwork = err instanceof TypeError;
      setRegStatus({
        type: 'error',
        message: isNetwork
          ? 'Could not reach backend server. Make sure it is running.'
          : err.message
      });
    } finally {
      setIsRegistering(false);
    }
  };

  const handleLoginChange = (e) => {
    const { name, value } = e.target;
    setLoginData((prev) => ({ ...prev, [name]: value }));
    setLoginErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!loginData.email.trim()) {
      nextErrors.email = 'Please enter your registered email address.';
    } else if (!emailRegex.test(loginData.email.trim())) {
      nextErrors.email = 'Please enter a valid email address format.';
    }

    if (!loginData.password) {
      nextErrors.password = 'Please enter your password.';
    }

    setLoginErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setLoginStatus({
        type: 'error',
        message: 'Please provide a valid email and password to sign in.'
      });
      return;
    }

    setIsLoggingIn(true);
    setLoginStatus(null);
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        auth: false,
        body: {
          email: loginData.email.trim().toLowerCase(),
          password: loginData.password
        }
      });

      onAuthSuccess(data.token, data.user);
      setProfileCheck(null);
      setUsersResult(null);
      setUsersError('');
      setLoginStatus({
        type: 'success',
        message: `Signed in as ${data.user.fullName} (role: ${data.user.role}). JWT Bearer token issued and active for 1 hour.`
      });
      setLoginData({ email: '', password: '' });
    } catch (err) {
      const isNetwork = err instanceof TypeError;
      setLoginStatus({
        type: 'error',
        message: isNetwork
          ? 'Could not connect to backend server.'
          : `Login failed (${err.status || 'Error'}): ${err.message}`
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleVerifyProfile = async () => {
    setProfileCheck({ type: 'info', message: 'Calling protected route GET /api/auth/me...' });
    try {
      const data = await apiFetch('/auth/me');
      setProfileCheck({
        type: 'success',
        message: `200 OK — Verified JWT for user #${data.user.id}: ${data.user.fullName} (${data.user.email}), role = "${data.user.role}".`
      });
    } catch (err) {
      setProfileCheck({
        type: 'error',
        message: `${err.status || 'Error'} — ${err.message}`
      });
    }
  };

  const handleLoadUsersDirectory = async () => {
    setIsLoadingUsers(true);
    setUsersError('');
    setUsersResult(null);
    try {
      const data = await apiFetch('/auth/users');
      setUsersResult(data.users || []);
    } catch (err) {
      setUsersError(`${err.status || 'Error'}: ${err.message}`);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  const fillDemoAccount = (email, password) => {
    setLoginData({ email, password });
    setLoginErrors({});
    setLoginStatus({
      type: 'info',
      message: `Filled demo credentials for ${email}. Click "Sign In to Workspace" to authenticate via POST /api/auth/login.`
    });
  };

  const getFieldClass = (field) => {
    if (!regTouched[field]) return 'form-control';
    return regErrors[field] ? 'form-control input-error' : 'form-control input-valid';
  };

  const tokenPreview = getStoredToken()
    ? `${getStoredToken().slice(0, 24)}...${getStoredToken().slice(-12)}`
    : '';

  return (
    <div>
      {/* Hero Banner */}
      <section className="hero-section">
        <div className="hero-grid">
          <div className="hero-content">
            <span className="hero-badge">Endterm Stage II &bull; SQL + bcrypt + JWT + Roles</span>
            <h1>Learner Registration &amp; JWT Account Access</h1>
            <p className="hero-lead">
              Accounts are stored in our SQL database with <strong>bcrypt</strong> password hashes.
              Successful login issues a signed <strong>JWT Bearer token</strong> (<code>expiresIn: 1h</code>)
              that unlocks protected Study Library routes and role-based permissions (<code>student</code> vs{' '}
              <code>instructor</code>).
            </p>
          </div>
          <div className="hero-visual">
            <img
              src="/images/dyslexia-reading.svg"
              alt="Learner profile and dyslexia reading preferences illustration"
              width="460"
              height="320"
            />
          </div>
        </div>
      </section>

      {/* Active JWT Session & Protected Routes Verification Panel */}
      {authUser && (
        <section className="section-block">
          <div className="form-panel">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: '1rem'
              }}
            >
              <div>
                <div className="badge-row">
                  <span className="badge badge-success">Authenticated Session (JWT Active)</span>
                  <span className="badge">Role: {authUser.role}</span>
                </div>
                <h2 style={{ marginTop: '0.35rem' }}>{authUser.fullName}</h2>
                <p>
                  <strong>Email:</strong> {authUser.email} &bull;{' '}
                  <strong>Preferred Mode:</strong> {authUser.preferredMode}
                  {authUser.birthday && (
                    <>
                      {' '}&bull; <strong>Age:</strong> {calculateExactAge(authUser.birthday)}
                    </>
                  )}
                </p>
                {tokenPreview && (
                  <p className="text-muted" style={{ fontSize: '0.9rem' }}>
                    <strong>Bearer Token:</strong> <code>{tokenPreview}</code>
                  </p>
                )}
              </div>

              <div className="cta-group" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onNavigate('library')}
                >
                  Open Protected Study Library
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleVerifyProfile}
                >
                  Verify GET /api/auth/me
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleLoadUsersDirectory}
                  disabled={isLoadingUsers}
                >
                  {isLoadingUsers
                    ? 'Loading...'
                    : 'Instructor Directory (GET /api/auth/users)'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onLogout();
                    setProfileCheck(null);
                    setUsersResult(null);
                    setUsersError('');
                  }}
                >
                  Sign Out
                </button>
              </div>
            </div>

            {profileCheck && (
              <div
                className={`status-banner ${profileCheck.type}`}
                role="status"
                style={{ marginTop: '1rem' }}
              >
                {profileCheck.message}
              </div>
            )}

            {usersError && (
              <div className="status-banner error" role="alert" style={{ marginTop: '1rem' }}>
                <strong>Role Protection Demo ({authUser.role}):</strong> {usersError}
              </div>
            )}

            {Array.isArray(usersResult) && (
              <div style={{ marginTop: '1.25rem' }}>
                <h3>Registered Accounts in SQL Database ({usersResult.length})</h3>
                <div className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Full Name</th>
                        <th>Email</th>
                        <th>Role</th>
                        <th>Reading Mode</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usersResult.map((u) => (
                        <tr key={u.id}>
                          <td>{u.id}</td>
                          <td>{u.fullName}</td>
                          <td>{u.email}</td>
                          <td>
                            <span className={`badge ${u.role === 'instructor' ? 'badge-success' : 'badge-neutral'}`}>
                              {u.role}
                            </span>
                          </td>
                          <td>{u.preferredMode}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dual Registration + Login Grid */}
      <section className="section-block">
        <div className="auth-grid">
          {/* Registration Form */}
          <div className="form-panel">
            <h2>Create Learner Account (SQL + bcrypt)</h2>
            <p className="text-muted">
              Register a real account saved to our SQL database. Passwords are salted and hashed
              with <code>bcryptjs</code> on the backend.
            </p>

            {regStatus && (
              <div className={`status-banner ${regStatus.type}`} role="status">
                {regStatus.message}
              </div>
            )}

            <form onSubmit={handleRegSubmit} noValidate>
              {/* 1. Full Name */}
              <div className="form-group">
                <label htmlFor="reg-fullname">1. Full Name *</label>
                <input
                  type="text"
                  id="reg-fullname"
                  name="fullName"
                  className={getFieldClass('fullName')}
                  placeholder="e.g., Bolat Alnur"
                  value={regData.fullName}
                  onChange={handleRegChange}
                  onBlur={handleRegBlur}
                />
                {regTouched.fullName && regErrors.fullName && (
                  <span className="field-error">{regErrors.fullName}</span>
                )}
              </div>

              {/* 2. Email */}
              <div className="form-group">
                <label htmlFor="reg-email">2. University or Personal Email *</label>
                <input
                  type="email"
                  id="reg-email"
                  name="email"
                  className={getFieldClass('email')}
                  placeholder="newlearner@lexilearn.edu"
                  value={regData.email}
                  onChange={handleRegChange}
                  onBlur={handleRegBlur}
                />
                {regTouched.email && regErrors.email && (
                  <span className="field-error">{regErrors.email}</span>
                )}
              </div>

              {/* 3. Birthday & 4. Preferred Reading Mode */}
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="reg-birthday">3. Birthday (Age &ge; 13) *</label>
                  <input
                    type="date"
                    id="reg-birthday"
                    name="birthday"
                    className={getFieldClass('birthday')}
                    value={regData.birthday}
                    onChange={handleRegChange}
                    onBlur={handleRegBlur}
                  />
                  {regTouched.birthday && regErrors.birthday && (
                    <span className="field-error">{regErrors.birthday}</span>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="reg-mode">4. Preferred Reading Mode *</label>
                  <select
                    id="reg-mode"
                    name="preferredMode"
                    className={getFieldClass('preferredMode')}
                    value={regData.preferredMode}
                    onChange={handleRegChange}
                    onBlur={handleRegBlur}
                  >
                    <option value="">Choose support mode...</option>
                    <option value="Text Simplification">AI Text Simplification</option>
                    <option value="Audio Explanations">AI Audio Explanations</option>
                    <option value="Both (Dual-Coding)">Both (Text + Audio Dual-Coding)</option>
                  </select>
                  {regTouched.preferredMode && regErrors.preferredMode && (
                    <span className="field-error">{regErrors.preferredMode}</span>
                  )}
                </div>
              </div>

              {/* Account Role Selection (2 roles: student vs instructor) */}
              <div className="form-group">
                <label htmlFor="reg-role">Account Role (Permissions) *</label>
                <select
                  id="reg-role"
                  name="role"
                  className="form-control"
                  value={regData.role}
                  onChange={handleRegChange}
                >
                  <option value="student">Student (Create &amp; Edit Study Modules)</option>
                  <option value="instructor">
                    Instructor (Full CRUD + Delete + Learners Directory)
                  </option>
                </select>
              </div>

              {/* 5. Password */}
              <div className="form-group">
                <label htmlFor="reg-password">5. Password *</label>
                <input
                  type="password"
                  id="reg-password"
                  name="password"
                  className={getFieldClass('password')}
                  placeholder="8+ chars, 1 uppercase, 1 lowercase, 1 digit"
                  value={regData.password}
                  onChange={handleRegChange}
                  onBlur={handleRegBlur}
                />
                <span className="field-hint">
                  Must contain 8+ characters, at least 1 uppercase, 1 lowercase, and 1 number.
                </span>
                {regTouched.password && regErrors.password && (
                  <span className="field-error">{regErrors.password}</span>
                )}
              </div>

              {/* 6. Confirm Password */}
              <div className="form-group">
                <label htmlFor="reg-confirm">6. Confirm Password *</label>
                <input
                  type="password"
                  id="reg-confirm"
                  name="confirmPassword"
                  className={getFieldClass('confirmPassword')}
                  placeholder="Re-enter your password"
                  value={regData.confirmPassword}
                  onChange={handleRegChange}
                  onBlur={handleRegBlur}
                />
                {regTouched.confirmPassword && regErrors.confirmPassword && (
                  <span className="field-error">{regErrors.confirmPassword}</span>
                )}
              </div>

              {/* 7. Terms & Privacy Consent */}
              <div className="form-group">
                <label className="checkbox-group" htmlFor="reg-consent">
                  <input
                    type="checkbox"
                    id="reg-consent"
                    name="consent"
                    checked={regData.consent}
                    onChange={handleRegChange}
                    onBlur={handleRegBlur}
                  />
                  <span>
                    7. I agree to the LexiLearn Accessibility Terms &amp; Privacy Policy (passwords
                    are hashed with bcrypt and never stored in plain text). *
                  </span>
                </label>
                {regTouched.consent && regErrors.consent && (
                  <span className="field-error">{regErrors.consent}</span>
                )}
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={isRegistering}
              >
                {isRegistering ? 'Creating Account...' : 'Register Account'}
              </button>
            </form>
          </div>

          {/* Login Form */}
          <div className="form-panel">
            <h2>Returning User Sign-In (JWT)</h2>
            <p className="text-muted">
              Sign in via <code>POST /api/auth/login</code> using a registered email or one of the
              seeded demo accounts below:
            </p>

            <div className="cta-group" style={{ marginTop: '0.5rem', marginBottom: '1rem' }}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => fillDemoAccount('instructor@lexilearn.edu', 'Instructor123!')}
              >
                Fill Instructor Demo
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => fillDemoAccount('student@lexilearn.edu', 'Student123!')}
              >
                Fill Student Demo
              </button>
            </div>

            {loginStatus && (
              <div className={`status-banner ${loginStatus.type}`} role="status">
                {loginStatus.message}
              </div>
            )}

            <form onSubmit={handleLoginSubmit} noValidate>
              <div className="form-group">
                <label htmlFor="login-email">Email Address *</label>
                <input
                  type="email"
                  id="login-email"
                  name="email"
                  className={`form-control ${loginErrors.email ? 'input-error' : ''}`}
                  placeholder="instructor@lexilearn.edu"
                  value={loginData.email}
                  onChange={handleLoginChange}
                />
                {loginErrors.email && <span className="field-error">{loginErrors.email}</span>}
              </div>

              <div className="form-group">
                <label htmlFor="login-password">Password *</label>
                <input
                  type="password"
                  id="login-password"
                  name="password"
                  className={`form-control ${loginErrors.password ? 'input-error' : ''}`}
                  placeholder="Enter your password"
                  value={loginData.password}
                  onChange={handleLoginChange}
                />
                {loginErrors.password && (
                  <span className="field-error">{loginErrors.password}</span>
                )}
              </div>

              <button
                type="submit"
                className="btn btn-secondary"
                style={{ width: '100%' }}
                disabled={isLoggingIn}
              >
                {isLoggingIn ? 'Verifying Credentials...' : 'Sign In to Workspace'}
              </button>
            </form>

            <div className="info-banner" style={{ marginTop: '1.75rem' }}>
              <h3>Demo Credentials &amp; Role Permissions</h3>
              <ul className="feature-list">
                <li>
                  <strong>Instructor:</strong> <code>instructor@lexilearn.edu</code> /{' '}
                  <code>Instructor123!</code> &mdash; Full CRUD (Create, Edit, Toggle, Delete) +
                  Registered Learners Directory.
                </li>
                <li>
                  <strong>Student:</strong> <code>student@lexilearn.edu</code> /{' '}
                  <code>Student123!</code> &mdash; Create, Edit &amp; Toggle materials, view own
                  profile; receives <code>403 Forbidden</code> on Delete &amp; Instructor Directory.
                </li>
                <li>
                  <strong>Security:</strong> Passwords hashed via <code>bcryptjs</code>, verified
                  via Bearer JWT middleware (<code>Authorization: Bearer &lt;token&gt;</code>).
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
