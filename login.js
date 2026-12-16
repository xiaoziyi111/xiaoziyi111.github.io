// ============================================================
// 登录模块
// ============================================================
(function () {
	'use strict';

	function $(id) { return document.getElementById(id); }

	function openLoginModal() {
		const modal = $('loginModal');
		if (!modal) return;
		modal.style.display = 'flex';
		modal.classList.add('show');
		document.body.style.overflow = 'hidden';
		const err = $('loginError');
		if (err) err.textContent = '';
		const email = $('loginEmail');
		if (email) email.focus();
	}

	function closeLoginModal() {
		const modal = $('loginModal');
		if (!modal) return;
		modal.style.display = 'none';
		modal.classList.remove('show');
		document.body.style.overflow = '';
	}

	async function handleLogin(e) {
		e.preventDefault();
		const emailEl = $('loginEmail');
		const passEl = $('loginPassword');
		const errEl = $('loginError');
		const btn = $('loginSubmitBtn');

		const email = (emailEl?.value || '').trim();
		const password = passEl?.value || '';

		if (errEl) errEl.textContent = '';
		if (!email || !password) {
			if (errEl) errEl.textContent = '请输入邮箱和密码';
			return;
		}
		if (!window.supabaseClient) {
			if (errEl) errEl.textContent = 'Supabase 尚未初始化，请检查配置';
			return;
		}

		if (btn) { btn.disabled = true; btn.textContent = '登录中...'; }

		try {
			const { data, error } = await window.supabaseClient.auth.signInWithPassword({
				email,
				password
			});

			if (error) {
				if (errEl) errEl.textContent = translateAuthError(error.message);
				return;
			}

			closeLoginModal();
			await window.AuthUI.refresh(data.user);
			if (typeof window.showNotification === 'function') {
				window.showNotification('登录成功！', 'success');
			}
		} catch (err) {
			if (errEl) errEl.textContent = '登录失败：' + (err.message || '网络错误');
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = '登录'; }
		}
	}

	function translateAuthError(msg) {
		const map = {
			'Invalid login credentials': '邮箱或密码错误',
			'Email not confirmed': '邮箱尚未验证，请检查邮箱',
			'Too many requests': '请求过于频繁，请稍后再试',
			'User not found': '用户不存在'
		};
		return map[msg] || msg || '登录失败';
	}

	document.addEventListener('DOMContentLoaded', () => {
		$('openLoginBtn')?.addEventListener('click', openLoginModal);
		$('closeLoginBtn')?.addEventListener('click', closeLoginModal);
		$('loginForm')?.addEventListener('submit', handleLogin);
		$('loginModal')?.addEventListener('click', function (e) {
			if (e.target === this) closeLoginModal();
		});
		$('goToRegister')?.addEventListener('click', (e) => {
			e.preventDefault();
			closeLoginModal();
			if (window.RegisterModule) window.RegisterModule.open();
		});
	});

	window.LoginModule = { open: openLoginModal, close: closeLoginModal };
})();