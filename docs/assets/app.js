(function () {
    'use strict';

    var STORAGE_USERS_KEY = 'nc_static_users_v1';
    var STORAGE_SESSION_KEY = 'nc_static_session_v1';
    var PER_PAGE = 15;
    var DEFAULT_CATEGORIES = ['Hot', 'Money', 'Entertainment', 'Technology', 'Sports'];

    var state = {
        categories: DEFAULT_CATEGORIES.slice(),
        articles: [],
        generatedAt: '',
        loaded: false,
        loadError: null,
        flashes: []
    };

    /* -------------------- Utilities -------------------- */
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function safeUrl(url) {
        if (!url) return '#';
        var trimmed = String(url).trim();
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
        return '#';
    }

    function formatDate(isoStr) {
        if (!isoStr) return '-';
        var d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function formatRelative(isoStr) {
        if (!isoStr) return 'just now';
        var d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        var diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
        if (diffSec < 60) return 'a few seconds ago';
        var diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return diffMin + (diffMin === 1 ? ' minute ago' : ' minutes ago');
        var diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return diffHr + (diffHr === 1 ? ' hour ago' : ' hours ago');
        var diffDay = Math.floor(diffHr / 24);
        return diffDay + (diffDay === 1 ? ' day ago' : ' days ago');
    }

    function addFlash(message, type) {
        state.flashes.push({ message: message, type: type || 'warning' });
    }

    function consumeFlashes() {
        var list = state.flashes.slice();
        state.flashes = [];
        return list;
    }

    /* -------------------- Local Auth & Subscription Store -------------------- */
    function getDefaultUsers() {
        return [
            {
                id: 1,
                email: 'test@example.com',
                username: 'test',
                password: hashLocal('123456'),
                member_since: '2018-12-28T10:00:00.000Z',
                last_seen: new Date().toISOString(),
                column1: 'Sports',
                column2: 'Money',
                column3: 'Entertainment'
            }
        ];
    }

    // Simple deterministic local hash for static demo (no real backend credentials)
    function hashLocal(raw) {
        var h = 2166136261;
        var s = 'nc_demo_salt:' + String(raw);
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return 'h_' + (h >>> 0).toString(16);
    }

    function loadUsers() {
        try {
            var raw = localStorage.getItem(STORAGE_USERS_KEY);
            if (!raw) {
                var defaults = getDefaultUsers();
                localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(defaults));
                return defaults;
            }
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (e) {
            // ignore storage errors
        }
        return getDefaultUsers();
    }

    function saveUsers(users) {
        try {
            localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(users));
        } catch (e) {
            // ignore storage errors
        }
    }

    function getSessionUserId() {
        try {
            var sid = sessionStorage.getItem(STORAGE_SESSION_KEY);
            if (sid) return parseInt(sid, 10);
            var lid = localStorage.getItem(STORAGE_SESSION_KEY);
            if (lid) return parseInt(lid, 10);
        } catch (e) {
            // ignore
        }
        return null;
    }

    function setSessionUserId(userId, remember) {
        try {
            sessionStorage.removeItem(STORAGE_SESSION_KEY);
            localStorage.removeItem(STORAGE_SESSION_KEY);
            if (userId) {
                if (remember) {
                    localStorage.setItem(STORAGE_SESSION_KEY, String(userId));
                } else {
                    sessionStorage.setItem(STORAGE_SESSION_KEY, String(userId));
                }
            }
        } catch (e) {
            // ignore
        }
    }

    function getCurrentUser() {
        var uid = getSessionUserId();
        if (!uid) return null;
        var users = loadUsers();
        for (var i = 0; i < users.length; i++) {
            if (users[i].id === uid) return users[i];
        }
        return null;
    }

    function updateUserRecord(updated) {
        var users = loadUsers();
        for (var i = 0; i < users.length; i++) {
            if (users[i].id === updated.id) {
                users[i] = updated;
                saveUsers(users);
                return;
            }
        }
    }

    function getOrderedCategories(user) {
        var all = state.categories.slice();
        if (!user) return all;
        var subs = [user.column1, user.column2, user.column3].filter(function (c) {
            return typeof c === 'string' && c.length >= 2 && all.indexOf(c) !== -1;
        });
        var seen = {};
        var ordered = [];
        subs.concat(all).forEach(function (c) {
            if (!seen[c]) {
                seen[c] = true;
                ordered.push(c);
            }
        });
        return ordered;
    }

    /* -------------------- Hash Router -------------------- */
    function parseRoute() {
        var hash = window.location.hash || '';
        if (!hash || hash === '#') {
            // Support initial ?category=...&page=... query string too
            var initParams = new URLSearchParams(window.location.search);
            return {
                path: '/',
                params: initParams
            };
        }
        var cleaned = hash.replace(/^#/, '');
        var qIndex = cleaned.indexOf('?');
        var path = qIndex >= 0 ? cleaned.slice(0, qIndex) : cleaned;
        var queryStr = qIndex >= 0 ? cleaned.slice(qIndex + 1) : '';
        if (!path || path[0] !== '/') path = '/' + path;
        return {
            path: path,
            params: new URLSearchParams(queryStr)
        };
    }

    function navigate(hashTarget) {
        var target = hashTarget.charAt(0) === '#' ? hashTarget : '#' + hashTarget;
        if (window.location.hash === target) {
            renderApp();
        } else {
            window.location.hash = target;
        }
    }

    function buildIndexHash(category, page, query) {
        var params = new URLSearchParams();
        if (category) params.set('category', category);
        if (page && page > 1) params.set('page', String(page));
        if (query) params.set('q', query);
        var qs = params.toString();
        return qs ? '#/?' + qs : '#/';
    }

    /* -------------------- Rendering Helpers -------------------- */
    function renderNavbar(route) {
        var navEl = document.getElementById('navbar-mount');
        var user = getCurrentUser();
        var categories = getOrderedCategories(user);
        var curCategory = route.path === '/' ? (route.params.get('category') || '') : '';

        var authHtml = '';
        if (user) {
            authHtml =
                '<li class="bjh-header-top-item dropdown" id="user-dropdown">' +
                '  <a href="javascript:void(0)" id="user-dropdown-toggle" aria-expanded="false">' +
                escapeHtml(user.username) +
                ' <b class="caret"></b></a>' +
                '  <ul class="dropdown-menu">' +
                '    <li><a href="#/change_password">Update password</a></li>' +
                '    <li><a href="#/change_email">Update email</a></li>' +
                '    <li><a href="#/information">User information</a></li>' +
                '    <li class="divider"></li>' +
                '    <li><a href="javascript:void(0)" id="logout-btn">Log out</a></li>' +
                '  </ul>' +
                '</li>';
        } else {
            authHtml =
                '<li class="bjh-header-top-item">' +
                '  <a href="#/login"' + (route.path === '/login' ? ' class="active-top"' : '') + '>Log in</a>' +
                '</li>';
        }

        var catHtml =
            '<li class="bjh-header-item' +
            (route.path === '/' && !curCategory ? ' bjh-header-item-choose' : '') +
            '"><a href="#/">Home</a></li>';

        categories.forEach(function (cat) {
            var active = route.path === '/' && curCategory === cat;
            catHtml +=
                '<li class="bjh-header-item' + (active ? ' bjh-header-item-choose' : '') + '">' +
                '<a href="' + buildIndexHash(cat, 1, '') + '">' + escapeHtml(cat) + '</a>' +
                '</li>';
        });

        navEl.innerHTML =
            '<header id="header-wrapper" class="bjh-header">' +
            '  <nav class="bjh-header-content">' +
            '    <a href="#/" class="bjh-header-logo" title="News Collection">' +
            '      <img src="assets/logo.png" alt="News Collection Logo">' +
            '    </a>' +
            '    <ul class="bjh-header-top">' +
            '      <li class="bjh-header-top-item">' +
            '        <a href="#/subscribe"' + (route.path === '/subscribe' ? ' class="active-top"' : '') + '>Subscription</a>' +
            '      </li>' +
            authHtml +
            '    </ul>' +
            '    <ul class="bjh-header-list">' +
            catHtml +
            '    </ul>' +
            '  </nav>' +
            '</header>';

        var toggle = document.getElementById('user-dropdown-toggle');
        var dropdown = document.getElementById('user-dropdown');
        if (toggle && dropdown) {
            toggle.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                dropdown.classList.toggle('open');
                toggle.setAttribute('aria-expanded', dropdown.classList.contains('open') ? 'true' : 'false');
            });
        }

        var logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', function (e) {
                e.preventDefault();
                setSessionUserId(null, false);
                addFlash('You have logged out!', 'info');
                navigate('#/');
            });
        }
    }

    function renderFlashes() {
        var el = document.getElementById('flash-mount');
        var flashes = consumeFlashes();
        if (!flashes.length) {
            el.innerHTML = '';
            return;
        }
        el.innerHTML = flashes
            .map(function (f) {
                return (
                    '<div class="alert alert-' + escapeHtml(f.type) + '" role="alert">' +
                    '  <button type="button" class="close" aria-label="Close">&times;</button>' +
                    escapeHtml(f.message) +
                    '</div>'
                );
            })
            .join('');

        el.querySelectorAll('.close').forEach(function (btn) {
            btn.addEventListener('click', function () {
                btn.parentElement.remove();
            });
        });
    }

    /* -------------------- Page Renderers -------------------- */
    function renderHomePage(route) {
        document.title = 'News Collection - Your Channel';
        var mount = document.getElementById('page-mount');

        if (!state.loaded) {
            mount.innerHTML = '<div class="empty-state">Loading news snapshot...</div>';
            return;
        }

        if (state.loadError) {
            mount.innerHTML =
                '<div class="alert alert-danger">Failed to load news data: ' +
                escapeHtml(state.loadError) +
                '</div>';
            return;
        }

        var curCategory = route.params.get('category') || '';
        var query = (route.params.get('q') || '').trim();
        var page = Math.max(1, parseInt(route.params.get('page') || '1', 10) || 1);

        var filtered = state.articles.filter(function (a) {
            if (curCategory && a.category !== curCategory) return false;
            if (query) {
                var qLower = query.toLowerCase();
                var hay = ((a.title || '') + ' ' + (a.abstract || '') + ' ' + (a.web_site || '')).toLowerCase();
                if (hay.indexOf(qLower) === -1) return false;
            }
            return true;
        });

        var totalItems = filtered.length;
        var totalPages = Math.max(1, Math.ceil(totalItems / PER_PAGE));
        if (page > totalPages) page = totalPages;

        var start = (page - 1) * PER_PAGE;
        var pageItems = filtered.slice(start, start + PER_PAGE);

        var toolbarHtml =
            '<div class="feed-toolbar">' +
            '  <div class="feed-summary">' +
            (curCategory ? 'Category: <strong>' + escapeHtml(curCategory) + '</strong> · ' : '<strong>All Categories</strong> · ') +
            totalItems + ' articles' +
            (state.generatedAt ? ' · Snapshot: ' + escapeHtml(state.generatedAt.slice(0, 10)) : '') +
            '  </div>' +
            '  <form class="feed-search" id="feed-search-form">' +
            '    <input type="search" id="feed-search-input" placeholder="Search headlines..." value="' + escapeHtml(query) + '">' +
            '    <button type="submit" class="btn btn-default btn-sm">Search</button>' +
            (query ? '<button type="button" id="feed-search-clear" class="btn btn-default btn-sm">Clear</button>' : '') +
            '  </form>' +
            '</div>';

        var listHtml = '';
        if (!pageItems.length) {
            listHtml = '<div class="empty-state">No articles matched your filter.</div>';
        } else {
            listHtml =
                '<div class="mod articles"><div id="articleList" class="article-list mod">' +
                pageItems
                    .map(function (article) {
                        var fallback = 'assets/thumbs/placeholder-' + encodeURIComponent((article.category || 'hot').toLowerCase()) + '.svg';
                        var url = safeUrl(article.url);
                        var abstractHtml = article.abstract
                            ? '<p class="art-abstract">' + escapeHtml(article.abstract) + '</p>'
                            : '';
                        return (
                            '<article class="article-info">' +
                            '  <div class="art-img">' +
                            '    <a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' +
                            '      <img src="' + escapeHtml(article.image || fallback) + '" alt="' + escapeHtml(article.title) + '" loading="lazy" onerror="this.onerror=null;this.src=\'' + fallback + '\';">' +
                            '    </a>' +
                            '  </div>' +
                            '  <div class="art-info">' +
                            '    <div class="title">' +
                            '      <a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' +
                            escapeHtml(article.title) +
                            '      </a>' +
                            '    </div>' +
                            abstractHtml +
                            '    <div class="art-other">' +
                            '      <div class="author">' +
                            '        <span>' + escapeHtml(article.web_site || 'News') + '</span>' +
                            '        <span>' + escapeHtml(article.publish_time || '') + '</span>' +
                            '      </div>' +
                            '      <div class="tags">' +
                            '        <a href="' + buildIndexHash(article.category, 1, '') + '">' + escapeHtml(article.category) + '</a>' +
                            '      </div>' +
                            '    </div>' +
                            '  </div>' +
                            '</article>'
                        );
                    })
                    .join('') +
                '</div></div>';
        }

        var paginationHtml = renderPaginationHtml(page, totalPages, curCategory, query);
        mount.innerHTML = toolbarHtml + listHtml + paginationHtml;

        var searchForm = document.getElementById('feed-search-form');
        if (searchForm) {
            searchForm.addEventListener('submit', function (e) {
                e.preventDefault();
                var val = (document.getElementById('feed-search-input').value || '').trim();
                navigate(buildIndexHash(curCategory, 1, val));
            });
        }
        var clearBtn = document.getElementById('feed-search-clear');
        if (clearBtn) {
            clearBtn.addEventListener('click', function () {
                navigate(buildIndexHash(curCategory, 1, ''));
            });
        }
    }

    function renderPaginationHtml(page, totalPages, category, query) {
        if (totalPages <= 1) return '';
        var pages = [];
        for (var p = 1; p <= totalPages; p++) {
            if (p <= 2 || p > totalPages - 2 || Math.abs(p - page) <= 2) {
                pages.push(p);
            } else if (pages[pages.length - 1] !== null) {
                pages.push(null);
            }
        }

        var html = '<div class="pagination-wrap"><ul class="pagination">';
        if (page > 1) {
            html += '<li><a href="' + buildIndexHash(category, page - 1, query) + '" aria-label="Previous">&laquo;</a></li>';
        } else {
            html += '<li class="disabled"><span>&laquo;</span></li>';
        }

        pages.forEach(function (p) {
            if (p === null) {
                html += '<li class="disabled"><span>&hellip;</span></li>';
            } else if (p === page) {
                html += '<li class="active"><a href="' + buildIndexHash(category, p, query) + '">' + p + '</a></li>';
            } else {
                html += '<li><a href="' + buildIndexHash(category, p, query) + '">' + p + '</a></li>';
            }
        });

        if (page < totalPages) {
            html += '<li><a href="' + buildIndexHash(category, page + 1, query) + '" aria-label="Next">&raquo;</a></li>';
        } else {
            html += '<li class="disabled"><span>&raquo;</span></li>';
        }

        html += '</ul></div>';
        return html;
    }

    function renderLoginPage(route) {
        document.title = 'News Collection - Log in';
        var mount = document.getElementById('page-mount');
        var nextHash = route.params.get('next') || '#/';

        mount.innerHTML =
            '<div class="page-header"><h1>Log in</h1></div>' +
            '<div class="form-col">' +
            '  <form id="login-form" novalidate>' +
            '    <div class="form-group">' +
            '      <label for="login-email">Email</label>' +
            '      <input type="email" class="form-control" id="login-email" required placeholder="test@example.com">' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="login-password">Password</label>' +
            '      <input type="password" class="form-control" id="login-password" required placeholder="123456">' +
            '    </div>' +
            '    <div class="checkbox">' +
            '      <label><input type="checkbox" id="login-remember" checked> Keep me logged in</label>' +
            '    </div>' +
            '    <div id="login-error" class="help-block"></div>' +
            '    <button type="submit" class="btn btn-default">Log in</button>' +
            '    <button type="button" id="fill-demo-btn" class="btn btn-primary" style="margin-left: 8px;">Fill Demo Account</button>' +
            '  </form>' +
            '  <div class="form-links">' +
            '    <p>New user? <a href="#/register">Register</a></p>' +
            '    <p>Forget password? <a href="#/reset">Reset</a></p>' +
            '  </div>' +
            '  <div class="demo-box">' +
            '    <strong>Static Demo Mode:</strong> Accounts and column subscriptions are stored locally in your browser (<code>localStorage</code>).<br>' +
            '    Demo account: <code>test@example.com</code> / <code>123456</code>' +
            '  </div>' +
            '</div>';

        document.getElementById('fill-demo-btn').addEventListener('click', function () {
            document.getElementById('login-email').value = 'test@example.com';
            document.getElementById('login-password').value = '123456';
        });

        document.getElementById('login-form').addEventListener('submit', function (e) {
            e.preventDefault();
            var email = document.getElementById('login-email').value.trim().toLowerCase();
            var password = document.getElementById('login-password').value;
            var remember = document.getElementById('login-remember').checked;
            var errEl = document.getElementById('login-error');

            if (!email || !password) {
                errEl.textContent = 'Please enter email and password.';
                return;
            }

            var users = loadUsers();
            var matched = null;
            for (var i = 0; i < users.length; i++) {
                if (users[i].email.toLowerCase() === email && users[i].password === hashLocal(password)) {
                    matched = users[i];
                    break;
                }
            }

            if (!matched) {
                errEl.textContent = 'Invalid email or password!';
                return;
            }

            matched.last_seen = new Date().toISOString();
            updateUserRecord(matched);
            setSessionUserId(matched.id, remember);
            addFlash('Welcome back, ' + matched.username + '!', 'success');
            navigate(nextHash.charAt(0) === '#' ? nextHash : '#/');
        });
    }

    function renderRegisterPage() {
        document.title = 'News Collection - Register';
        var mount = document.getElementById('page-mount');

        mount.innerHTML =
            '<div class="page-header"><h1>Register</h1></div>' +
            '<div class="form-col">' +
            '  <form id="register-form" novalidate>' +
            '    <div class="form-group">' +
            '      <label for="reg-email">Email</label>' +
            '      <input type="email" class="form-control" id="reg-email" required>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="reg-username">Username</label>' +
            '      <input type="text" class="form-control" id="reg-username" required placeholder="Starts with a letter">' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="reg-password">Password</label>' +
            '      <input type="password" class="form-control" id="reg-password" required placeholder="At least 6 characters">' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="reg-password2">Confirm password</label>' +
            '      <input type="password" class="form-control" id="reg-password2" required>' +
            '    </div>' +
            '    <div id="reg-error" class="help-block"></div>' +
            '    <button type="submit" class="btn btn-default">Register</button>' +
            '  </form>' +
            '  <div class="demo-box">' +
            '    In static mode, registration activates immediately in your browser without email verification.' +
            '  </div>' +
            '</div>';

        document.getElementById('register-form').addEventListener('submit', function (e) {
            e.preventDefault();
            var email = document.getElementById('reg-email').value.trim().toLowerCase();
            var username = document.getElementById('reg-username').value.trim();
            var password = document.getElementById('reg-password').value;
            var password2 = document.getElementById('reg-password2').value;
            var errEl = document.getElementById('reg-error');

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                errEl.textContent = 'Please enter a valid email address.';
                return;
            }
            if (!/^[A-Za-z][A-Za-z0-9_.]*$/.test(username)) {
                errEl.textContent = 'Username must start with a letter and can only contain letters, numbers, dots, and underscores.';
                return;
            }
            if (password.length < 6) {
                errEl.textContent = 'Password must have at least 6 characters.';
                return;
            }
            if (password !== password2) {
                errEl.textContent = 'Passwords must match.';
                return;
            }

            var users = loadUsers();
            for (var i = 0; i < users.length; i++) {
                if (users[i].email.toLowerCase() === email) {
                    errEl.textContent = 'Email is already registered!';
                    return;
                }
                if (users[i].username.toLowerCase() === username.toLowerCase()) {
                    errEl.textContent = 'Username already exists!';
                    return;
                }
            }

            var now = new Date().toISOString();
            var newUser = {
                id: Date.now(),
                email: email,
                username: username,
                password: hashLocal(password),
                member_since: now,
                last_seen: now,
                column1: state.categories[0] || 'Hot',
                column2: state.categories[1] || 'Money',
                column3: state.categories[2] || 'Entertainment'
            };
            users.push(newUser);
            saveUsers(users);
            setSessionUserId(newUser.id, true);
            addFlash('Registration succeeded! You are now logged in locally.', 'success');
            navigate('#/');
        });
    }

    function renderSubscribePage() {
        var user = getCurrentUser();
        if (!user) {
            addFlash('Please log in to customize your column subscriptions.', 'warning');
            navigate('#/login?next=' + encodeURIComponent('#/subscribe'));
            return;
        }

        document.title = 'News Collection - Column Subscription';
        var mount = document.getElementById('page-mount');

        function buildOptions(selected) {
            return state.categories
                .map(function (cat) {
                    return '<option value="' + escapeHtml(cat) + '"' + (cat === selected ? ' selected' : '') + '>' + escapeHtml(cat) + '</option>';
                })
                .join('');
        }

        mount.innerHTML =
            '<div class="page-header"><h1>Column Subscription</h1></div>' +
            '<div class="form-col">' +
            '  <form id="subscribe-form">' +
            '    <div class="form-group">' +
            '      <label for="sub-col1">Column 1</label>' +
            '      <select class="form-control" id="sub-col1">' + buildOptions(user.column1 || state.categories[0]) + '</select>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="sub-col2">Column 2</label>' +
            '      <select class="form-control" id="sub-col2">' + buildOptions(user.column2 || state.categories[1]) + '</select>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="sub-col3">Column 3</label>' +
            '      <select class="form-control" id="sub-col3">' + buildOptions(user.column3 || state.categories[2]) + '</select>' +
            '    </div>' +
            '    <button type="submit" class="btn btn-default">Submit</button>' +
            '  </form>' +
            '  <div class="demo-box">' +
            '    Your selected columns appear first in the top navigation bar and are saved in your browser.' +
            '  </div>' +
            '</div>';

        document.getElementById('subscribe-form').addEventListener('submit', function (e) {
            e.preventDefault();
            user.column1 = document.getElementById('sub-col1').value;
            user.column2 = document.getElementById('sub-col2').value;
            user.column3 = document.getElementById('sub-col3').value;
            user.last_seen = new Date().toISOString();
            updateUserRecord(user);
            addFlash('Subscription has updated!', 'success');
            renderApp();
        });
    }

    function renderInformationPage() {
        var user = getCurrentUser();
        if (!user) {
            addFlash('Please log in to view user information.', 'warning');
            navigate('#/login?next=' + encodeURIComponent('#/information'));
            return;
        }

        document.title = 'News Collection - User Information';
        var mount = document.getElementById('page-mount');
        var subs = [user.column1, user.column2, user.column3].filter(Boolean).join(', ') || 'Default';

        mount.innerHTML =
            '<div class="page-header"><h1>User Information</h1></div>' +
            '<div class="profile-card">' +
            '  <h3>Username: ' + escapeHtml(user.username) + '</h3>' +
            '  <p><strong>Email:</strong> ' + escapeHtml(user.email) + '</p>' +
            '  <p><strong>Register time:</strong> ' + escapeHtml(formatDate(user.member_since)) + '</p>' +
            '  <p><strong>Last log in time:</strong> ' + escapeHtml(formatRelative(user.last_seen)) + '</p>' +
            '  <p><strong>Subscribed columns:</strong> ' + escapeHtml(subs) + '</p>' +
            '  <div class="profile-actions">' +
            '    <a class="btn btn-default" href="#/subscribe">Subscribed columns</a>' +
            '    <a class="btn btn-default" href="#/change_password">Update password</a>' +
            '    <a class="btn btn-default" href="#/change_email">Update email</a>' +
            '  </div>' +
            '</div>';
    }

    function renderChangePasswordPage() {
        var user = getCurrentUser();
        if (!user) {
            addFlash('Please log in first.', 'warning');
            navigate('#/login?next=' + encodeURIComponent('#/change_password'));
            return;
        }

        document.title = 'News Collection - Password Update';
        var mount = document.getElementById('page-mount');

        mount.innerHTML =
            '<div class="page-header"><h1>Password Update</h1></div>' +
            '<div class="form-col">' +
            '  <form id="chg-pwd-form" novalidate>' +
            '    <div class="form-group">' +
            '      <label for="old-pwd">Password</label>' +
            '      <input type="password" class="form-control" id="old-pwd" required>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="new-pwd">New password</label>' +
            '      <input type="password" class="form-control" id="new-pwd" required>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="new-pwd2">Confirm password</label>' +
            '      <input type="password" class="form-control" id="new-pwd2" required>' +
            '    </div>' +
            '    <div id="chg-pwd-error" class="help-block"></div>' +
            '    <button type="submit" class="btn btn-default">Submit</button>' +
            '  </form>' +
            '</div>';

        document.getElementById('chg-pwd-form').addEventListener('submit', function (e) {
            e.preventDefault();
            var oldPwd = document.getElementById('old-pwd').value;
            var newPwd = document.getElementById('new-pwd').value;
            var newPwd2 = document.getElementById('new-pwd2').value;
            var errEl = document.getElementById('chg-pwd-error');

            if (user.password !== hashLocal(oldPwd)) {
                errEl.textContent = 'Password is incorrect!';
                return;
            }
            if (newPwd.length < 6) {
                errEl.textContent = 'New password must have at least 6 characters.';
                return;
            }
            if (newPwd !== newPwd2) {
                errEl.textContent = 'Passwords must match!';
                return;
            }
            user.password = hashLocal(newPwd);
            updateUserRecord(user);
            addFlash('Password update succeeded!', 'success');
            navigate('#/');
        });
    }

    function renderChangeEmailPage() {
        var user = getCurrentUser();
        if (!user) {
            addFlash('Please log in first.', 'warning');
            navigate('#/login?next=' + encodeURIComponent('#/change_email'));
            return;
        }

        document.title = 'News Collection - Email Update';
        var mount = document.getElementById('page-mount');

        mount.innerHTML =
            '<div class="page-header"><h1>Email Update</h1></div>' +
            '<div class="form-col">' +
            '  <form id="chg-email-form" novalidate>' +
            '    <div class="form-group">' +
            '      <label for="new-email">New email</label>' +
            '      <input type="email" class="form-control" id="new-email" required>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="email-pwd">Password</label>' +
            '      <input type="password" class="form-control" id="email-pwd" required>' +
            '    </div>' +
            '    <div id="chg-email-error" class="help-block"></div>' +
            '    <button type="submit" class="btn btn-default">Submit</button>' +
            '  </form>' +
            '</div>';

        document.getElementById('chg-email-form').addEventListener('submit', function (e) {
            e.preventDefault();
            var newEmail = document.getElementById('new-email').value.trim().toLowerCase();
            var pwd = document.getElementById('email-pwd').value;
            var errEl = document.getElementById('chg-email-error');

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
                errEl.textContent = 'Please enter a valid email address.';
                return;
            }
            if (user.password !== hashLocal(pwd)) {
                errEl.textContent = 'Password is incorrect!';
                return;
            }
            var users = loadUsers();
            for (var i = 0; i < users.length; i++) {
                if (users[i].id !== user.id && users[i].email.toLowerCase() === newEmail) {
                    errEl.textContent = 'Email is already registered!';
                    return;
                }
            }
            user.email = newEmail;
            updateUserRecord(user);
            addFlash('Email change succeeded!', 'success');
            navigate('#/information');
        });
    }

    function renderResetPasswordPage() {
        document.title = 'News Collection - Password Reset';
        var mount = document.getElementById('page-mount');

        mount.innerHTML =
            '<div class="page-header"><h1>Password Reset</h1></div>' +
            '<div class="form-col">' +
            '  <form id="reset-pwd-form" novalidate>' +
            '    <div class="form-group">' +
            '      <label for="reset-email">Email</label>' +
            '      <input type="email" class="form-control" id="reset-email" required placeholder="test@example.com">' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="reset-pwd">New password</label>' +
            '      <input type="password" class="form-control" id="reset-pwd" required>' +
            '    </div>' +
            '    <div class="form-group">' +
            '      <label for="reset-pwd2">Confirm password</label>' +
            '      <input type="password" class="form-control" id="reset-pwd2" required>' +
            '    </div>' +
            '    <div id="reset-error" class="help-block"></div>' +
            '    <button type="submit" class="btn btn-default">Submit</button>' +
            '  </form>' +
            '  <div class="demo-box">' +
            '    Static demo mode resets your locally stored browser account password directly without sending email.' +
            '  </div>' +
            '</div>';

        document.getElementById('reset-pwd-form').addEventListener('submit', function (e) {
            e.preventDefault();
            var email = document.getElementById('reset-email').value.trim().toLowerCase();
            var newPwd = document.getElementById('reset-pwd').value;
            var newPwd2 = document.getElementById('reset-pwd2').value;
            var errEl = document.getElementById('reset-error');

            if (newPwd.length < 6) {
                errEl.textContent = 'Password must have at least 6 characters.';
                return;
            }
            if (newPwd !== newPwd2) {
                errEl.textContent = 'Passwords must match!';
                return;
            }

            var users = loadUsers();
            var found = null;
            for (var i = 0; i < users.length; i++) {
                if (users[i].email.toLowerCase() === email) {
                    found = users[i];
                    break;
                }
            }
            if (!found) {
                errEl.textContent = 'Email is not registered in this browser!';
                return;
            }
            found.password = hashLocal(newPwd);
            updateUserRecord(found);
            addFlash('Password reset succeeded! Please log in with your new password.', 'success');
            navigate('#/login');
        });
    }

    /* -------------------- Main Render Dispatcher -------------------- */
    function renderApp() {
        var route = parseRoute();
        renderNavbar(route);
        renderFlashes();

        switch (route.path) {
            case '/':
            case '/index.html':
                renderHomePage(route);
                break;
            case '/login':
                renderLoginPage(route);
                break;
            case '/register':
                renderRegisterPage();
                break;
            case '/subscribe':
                renderSubscribePage();
                break;
            case '/information':
                renderInformationPage();
                break;
            case '/change_password':
                renderChangePasswordPage();
                break;
            case '/change_email':
                renderChangeEmailPage();
                break;
            case '/reset':
                renderResetPasswordPage();
                break;
            default:
                renderHomePage({ path: '/', params: new URLSearchParams() });
                break;
        }
        window.scrollTo(0, 0);
    }

    /* -------------------- Bootstrap -------------------- */
    document.addEventListener('click', function () {
        var dd = document.getElementById('user-dropdown');
        if (dd) dd.classList.remove('open');
    });

    window.addEventListener('hashchange', renderApp);

    function init() {
        loadUsers();
        renderApp();

        fetch('data/articles.json')
            .then(function (resp) {
                if (!resp.ok) throw new Error('HTTP ' + resp.status);
                return resp.json();
            })
            .then(function (data) {
                state.categories = Array.isArray(data.categories) && data.categories.length
                    ? data.categories
                    : DEFAULT_CATEGORIES.slice();
                state.articles = Array.isArray(data.articles) ? data.articles : [];
                state.generatedAt = data.generated_at || '';
                state.loaded = true;
                renderApp();
            })
            .catch(function (err) {
                state.loaded = true;
                state.loadError = err && err.message ? err.message : 'Unable to fetch articles.json';
                renderApp();
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
