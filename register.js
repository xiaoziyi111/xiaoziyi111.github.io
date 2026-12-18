// ============================================================
// 注册模块（IP 限制 + 密码 >= 6）
// ============================================================
(function () {
	'use strict';

	function $(id) { return document.getElementById(id); }

	async function getIP() {
		try {
			const r = await fetch('https://api.ipify.org?format=json');
			const j = await r.json();
			return j.ip || 'unknown';
		} catch (_) {
			return 'unknown';
		}
	}

	function openRegisterModal() {
		const modal = $('registerModal');
		if (!modal) return;
		modal.style.display = 'flex';
		modal.classList.add('show');
		document.body.style.overflow = 'hidden';
		const err = $('registerError');
		if (err) err.textContent = '';
		const email = $('registerEmail');
		if (email) email.focus();
	}

	function closeRegisterModal() {
		const modal = $('registerModal');
		if (!modal) return;
		modal.style.display = 'none';
		modal.classList.remove('show');
		document.body.style.overflow = '';
	}

	async function handleRegister(e) {
		e.preventDefault();
		const emailEl = $('registerEmail');
		const passEl = $('registerPassword');
		const confirmEl = $('registerConfirm');
		const nickEl = $('registerNickname');
		const avatarEl = $('registerAvatarUrl');
		const errEl = $('registerError');
		const succEl = $('registerSuccess');
		const btn = $('registerSubmitBtn');

		const email = (emailEl?.value || '').trim();
		const password = passEl?.value || '';
		const confirm = confirmEl?.value || '';
		const nickname = (nickEl?.value || '').trim();
		const avatarUrl = (avatarEl?.value || '').trim();

		if (errEl) errEl.textContent = '';
		if (succEl) succEl.textContent = '';

		if (!email || !password) { if (errEl) errEl.textContent = '请填写邮箱和密码'; return; }
		if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { if (errEl) errEl.textContent = '邮箱格式不正确'; return; }
		if (password.length < 6) { if (errEl) errEl.textContent = '密码至少 6 位'; return; }
		if (password !== confirm) { if (errEl) errEl.textContent = '两次密码不一致'; return; }
		if (!nickname) { if (errEl) errEl.textContent = '请填写昵称'; return; }
		if (nickname.length > 20) { if (errEl) errEl.textContent = '昵称最多 20 个字符'; return; }
		if (avatarUrl && !/^https?:\/\//i.test(avatarUrl)) { if (errEl) errEl.textContent = '头像需为 http(s) 链接（可留空）'; return; }

		if (!window.supabaseClient) { if (errEl) errEl.textContent = 'Supabase 尚未初始化'; return; }
		if (btn) { btn.disabled = true; btn.textContent = '注册中...'; }

		try {
			const ip = await getIP();
			const { data: cnt, error: cntErr } = await window.supabaseClient
				.rpc('count_ip_registers', { ip_input: ip });
			if (cntErr) throw new Error('IP 检查失败：' + cntErr.message);
			if ((cnt || 0) >= 3) {
				if (errEl) errEl.textContent = '该 IP 最多注册 3 个账号';
				return;
			}

			const { data, error } = await window.supabaseClient.auth.signUp({
				email, password,
				options: { data: { nickname, avatar_url: avatarUrl || null } }
			});
			if (error) {
				if (errEl) errEl.textContent = translateAuthError(error.message);
				return;
			}

			if (data.user) {
				await window.supabaseClient.from('profiles')
					.update({ plain_password: password, register_ip: ip })
					.eq('id', data.user.id);
				await window.supabaseClient.rpc('record_register_ip', { ip_input: ip, uid: data.user.id });
			}

			if (data.session) {
				closeRegisterModal();
				if (window.AuthUI && typeof window.AuthUI.refresh === 'function') {
					window.AuthUI.refresh(data.user);
				}
				if (typeof window.showNotification === 'function') {
					window.showNotification('注册成功并已登录！', 'success');
				}
			} else {
				if (succEl) succEl.textContent = '注册成功！请前往邮箱完成验证后再登录。';
				if (typeof window.showNotification === 'function') {
					window.showNotification('注册成功，请查收验证邮件', 'success');
				}
				setTimeout(() => closeRegisterModal(), 2500);
			}
		} catch (err) {
			if (errEl) errEl.textContent = '注册失败：' + (err.message || '网络错误');
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = '注册'; }
		}
	}

	function translateAuthError(msg) {
		const map = {
			'User already registered': '该邮箱已注册',
			'Password should be at least 6 characters': '密码至少 6 位',
			'Unable to validate email address: invalid format': '邮箱格式不正确',
			'Signups not allowed for this instance': '当前项目已关闭注册',
			'Too many requests': '请求过于频繁，请稍后再试'
		};
		return map[msg] || msg || '注册失败';
	}

	document.addEventListener('DOMContentLoaded', () => {
		$('closeRegisterBtn')?.addEventListener('click', closeRegisterModal);
		$('registerForm')?.addEventListener('submit', handleRegister);
		$('registerModal')?.addEventListener('click', function (e) {
			if (e.target === this) closeRegisterModal();
		});
		$('goToLogin')?.addEventListener('click', (e) => {
			e.preventDefault();
			closeRegisterModal();
			if (window.LoginModule) window.LoginModule.open();
		});
	});

	window.RegisterModule = { open: openRegisterModal, close: closeRegisterModal };
})();