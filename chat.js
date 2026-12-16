// ============================================================
// 聊天室逻辑
// ============================================================
(function () {
	'use strict';

	const $ = id => document.getElementById(id);
	let currentUser = null;
	let currentProfile = null;
	let isAdmin = false;
	let currentGroupId = null;
	let groups = [];
	let realtimeChannel = null;

	// ========== 工具 ==========
	function timeStr(ts) {
		const d = new Date(ts);
		const p = n => n < 10 ? '0' + n : n;
		return `${p(d.getHours())}:${p(d.getMinutes())}`;
	}
	function esc(s) {
		return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
	}

	// ========== 认证状态 ==========
	async function checkAuth() {
		const { data: { session } } = await window.supabaseClient.auth.getSession();
		if (session?.user) {
			currentUser = session.user;
			await loadProfile();
			await initAfterLogin();
		} else {
			$('authOverlay').classList.remove('hidden');
		}
		window.supabaseClient.auth.onAuthStateChange(async (_e, session) => {
			if (session?.user) {
				currentUser = session.user;
				await loadProfile();
				await initAfterLogin();
			} else {
				currentUser = null;
				currentProfile = null;
				isAdmin = false;
				$('authOverlay').classList.remove('hidden');
			}
		});
	}

	async function loadProfile() {
		let { data } = await window.supabaseClient
			.from('profiles').select('*').eq('id', currentUser.id).maybeSingle();
		if (!data) {
			const nickname = currentUser.user_metadata?.nickname || currentUser.email.split('@')[0];
			await window.supabaseClient.from('profiles').insert({
				id: currentUser.id, nickname,
				avatar_url: currentUser.user_metadata?.avatar_url || null
			});
			({ data } = await window.supabaseClient.from('profiles').select('*').eq('id', currentUser.id).maybeSingle());
		}
		currentProfile = data;
		const { data: adminRow } = await window.supabaseClient
			.from('admins').select('user_id').eq('user_id', currentUser.id).maybeSingle();
		isAdmin = !!adminRow;
	}

	async function initAfterLogin() {
		$('authOverlay').classList.add('hidden');
		$('meNickname').textContent = currentProfile?.nickname || '用户';
		if (currentProfile?.avatar_url) {
			$('meAvatarImg').src = currentProfile.avatar_url;
			$('meAvatarImg').style.display = 'block';
			$('meAvatarFallback').style.display = 'none';
		} else {
			$('meAvatarImg').style.display = 'none';
			$('meAvatarFallback').style.display = 'flex';
			$('meAvatarFallback').textContent = (currentProfile?.nickname || '?').charAt(0).toUpperCase();
		}
		if (isAdmin) $('adminBtn').style.display = 'block';
		if (currentProfile?.is_banned) {
			$('chatInputArea').style.display = 'none';
			$('bannedTip').style.display = 'block';
		} else {
			$('chatInputArea').style.display = 'flex';
			$('bannedTip').style.display = 'none';
		}
		await loadGroups();
		subscribeRealtime();
	}

	// ========== 群组 ==========
	async function loadGroups() {
		const { data, error } = await window.supabaseClient
			.from('groups').select('*').order('created_at', { ascending: true });
		if (error) { console.error(error); return; }
		groups = data || [];
		renderGroups();
	}

	function renderGroups() {
		const el = $('groupList');
		if (!groups.length) {
			el.innerHTML = '<div class="empty-tip">还没有群组，点右上角 + 创建</div>';
			return;
		}
		el.innerHTML = groups.map(g => `
			<div class="group-item ${g.id === currentGroupId ? 'active' : ''}" data-id="${g.id}">
				<i class="fas fa-users"></i>
				<span>${esc(g.name)}</span>
				${g.owner_id === currentUser?.id ? '<span class="owner-tag">我的</span>' : ''}
			</div>
		`).join('');
		el.querySelectorAll('.group-item').forEach(item => {
			item.addEventListener('click', () => selectGroup(Number(item.dataset.id)));
		});
	}

	function selectGroup(id) {
		currentGroupId = id;
		const g = groups.find(x => x.id === id);
		$('chatTitle').textContent = g ? g.name : '未知群';
		$('deleteGroupBtn').style.display = (isAdmin || g?.owner_id === currentUser?.id) ? 'block' : 'none';
		renderGroups();
		loadMessages();
		loadMembers();
	}

	async function createGroup() {
		const name = $('newGroupName').value.trim();
		const errEl = $('createGroupError');
		errEl.textContent = '';
		if (!name) { errEl.textContent = '请输入群名称'; return; }
		const { error } = await window.supabaseClient.from('groups').insert({
			name, owner_id: currentUser.id
		});
		if (error) {
			if (error.code === '23505') errEl.textContent = '你已创建过一个群，每人只能建一个';
			else errEl.textContent = error.message;
			return;
		}
		$('createGroupModal').classList.remove('show');
		$('newGroupName').value = '';
		await loadGroups();
	}

	async function deleteGroup() {
		if (!currentGroupId) return;
		if (!confirm('确定删除当前群组及所有消息？')) return;
		const { error } = await window.supabaseClient.from('groups').delete().eq('id', currentGroupId);
		if (error) { alert(error.message); return; }
		currentGroupId = null;
		$('chatTitle').textContent = '请选择一个群';
		$('messageList').innerHTML = '<div class="empty-tip">选择左侧群组开始聊天</div>';
		$('chatInputArea').style.display = 'none';
		await loadGroups();
	}

	// ========== 消息 ==========
	async function loadMessages() {
		if (!currentGroupId) return;
		const { data, error } = await window.supabaseClient
			.from('messages').select('*, profiles(nickname, avatar_url)')
			.eq('group_id', currentGroupId)
			.order('created_at', { ascending: true })
			.limit(200);
		if (error) { console.error(error); return; }
		renderMessages(data || []);
	}

	function renderMessages(msgs) {
		const el = $('messageList');
		if (!msgs.length) {
			el.innerHTML = '<div class="empty-tip">还没有消息，来说第一句吧</div>';
			return;
		}
		el.innerHTML = msgs.map(m => {
			const mine = m.user_id === currentUser?.id;
			const nick = m.profiles?.nickname || '用户';
			const avatar = m.profiles?.avatar_url;
			const avatarHtml = avatar
				? `<img class="message-avatar" src="${esc(avatar)}" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="message-avatar-fallback" style="display:none">${esc(nick.charAt(0).toUpperCase())}</div>`
				: `<div class="message-avatar-fallback">${esc(nick.charAt(0).toUpperCase())}</div>`;
			const canDelete = mine || isAdmin;
			return `
			<div class="message-row ${mine ? 'mine' : ''}" data-msg-id="${m.id}">
				${avatarHtml}
				<div class="message-content-wrap">
					<span class="message-sender">${esc(nick)} · ${timeStr(m.created_at)}</span>
					<div class="message-bubble">${esc(m.content)}</div>
					${canDelete ? `<button class="message-delete-btn" data-id="${m.id}"><i class="fas fa-trash"></i> 删除</button>` : ''}
				</div>
			</div>`;
		}).join('');
		el.querySelectorAll('.message-delete-btn').forEach(btn => {
			btn.addEventListener('click', () => deleteMessage(Number(btn.dataset.id)));
		});
		el.scrollTop = el.scrollHeight;
	}

	async function sendMessage() {
		if (!currentGroupId || !currentUser) return;
		const input = $('messageInput');
		const content = input.value.trim();
		if (!content) return;
		if (currentProfile?.is_banned) { alert('你已被封禁，无法发言'); return; }
		input.disabled = true;
		const { error } = await window.supabaseClient.from('messages').insert({
			group_id: currentGroupId,
			user_id: currentUser.id,
			content
		});
		input.disabled = false;
		if (error) { alert('发送失败：' + error.message); return; }
		input.value = '';
		input.focus();
	}

	async function deleteMessage(id) {
		if (!confirm('确定删除这条消息？')) return;
		const { error } = await window.supabaseClient.from('messages').delete().eq('id', id);
		if (error) { alert('删除失败：' + error.message); return; }
		await loadMessages();
	}

	// ========== 成员 ==========
	async function loadMembers() {
		if (!currentGroupId) return;
		const group = groups.find(g => g.id === currentGroupId);
		const { data: msgs } = await window.supabaseClient
			.from('messages').select('user_id').eq('group_id', currentGroupId);
		const ids = [...new Set((msgs || []).map(m => m.user_id))];
		if (group && !ids.includes(group.owner_id)) ids.push(group.owner_id);
		const el = $('memberList');
		if (!ids.length) { el.innerHTML = '<div class="empty-tip">暂无成员</div>'; return; }
		const { data: profiles } = await window.supabaseClient
			.from('profiles').select('id, nickname, avatar_url, is_banned').in('id', ids);
		el.innerHTML = (profiles || []).map(p => `
			<div class="member-item">
				${p.avatar_url
					? `<img class="avatar-sm" src="${esc(p.avatar_url)}">`
					: `<div class="avatar-fallback">${esc((p.nickname||'?').charAt(0).toUpperCase())}</div>`}
				<span>${esc(p.nickname)}</span>
				${p.is_banned ? '<span class="banned-tag">已封</span>' : ''}
				${p.id === group?.owner_id ? '<span class="owner-tag">群主</span>' : ''}
			</div>
		`).join('');
	}

	// ========== Realtime ==========
	function subscribeRealtime() {
		if (realtimeChannel) window.supabaseClient.removeChannel(realtimeChannel);
		realtimeChannel = window.supabaseClient
			.channel('chat-room')
			.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
				if (payload.new.group_id === currentGroupId) loadMessages();
			})
			.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, payload => {
				if (payload.old.group_id === currentGroupId) loadMessages();
			})
			.on('postgres_changes', { event: '*', schema: 'public', table: 'groups' }, () => {
				loadGroups();
			})
			.subscribe();
	}

	// ========== 管理后台 ==========
	async function openAdmin() {
		if (!isAdmin) return;
		$('adminModal').classList.add('show');
		await loadAdminData();
	}
	async function loadAdminData() {
		// 群组
		const { data: gs } = await window.supabaseClient.from('groups').select('*').order('created_at');
		$('adminGroupsList').innerHTML = (gs || []).map(g => `
			<div class="admin-item">
				<span><i class="fas fa-users"></i> ${esc(g.name)}</span>
				<button data-group-id="${g.id}">删除群</button>
			</div>
		`).join('') || '<div class="empty-tip">暂无群组</div>';
		$('adminGroupsList').querySelectorAll('button').forEach(b => {
			b.addEventListener('click', async () => {
				if (!confirm('确定删除该群及所有消息？')) return;
				await window.supabaseClient.from('groups').delete().eq('id', Number(b.dataset.groupId));
				await loadAdminData();
				await loadGroups();
			});
		});
		// 用户
		const { data: users } = await window.supabaseClient.from('profiles').select('*').order('created_at');
		$('adminUsersList').innerHTML = (users || []).map(u => `
			<div class="admin-item">
				<span>${esc(u.nickname)} ${u.is_banned ? '<span class="banned-tag">已封</span>' : ''}</span>
				<button class="${u.is_banned ? 'unban' : 'ban'}" data-uid="${u.id}" data-banned="${u.is_banned}">
					${u.is_banned ? '解封' : '封禁'}
				</button>
			</div>
		`).join('');
		$('adminUsersList').querySelectorAll('button').forEach(b => {
			b.addEventListener('click', async () => {
				const uid = b.dataset.uid;
				const banned = b.dataset.banned === 'true';
				await window.supabaseClient.from('profiles').update({ is_banned: !banned }).eq('id', uid);
				await loadAdminData();
			});
		});
	}

	// ========== 认证表单 ==========
	function bindAuth() {
		document.querySelectorAll('.auth-tab').forEach(tab => {
			tab.addEventListener('click', () => {
				document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
				tab.classList.add('active');
				const isLogin = tab.dataset.auth === 'login';
				$('loginForm').style.display = isLogin ? 'flex' : 'none';
				$('registerForm').style.display = isLogin ? 'none' : 'flex';
			});
		});
		$('loginForm').addEventListener('submit', async e => {
			e.preventDefault();
			const err = $('loginError'); err.textContent = '';
			const btn = e.target.querySelector('button[type=submit]');
			btn.disabled = true; btn.textContent = '登录中...';
			const { error } = await window.supabaseClient.auth.signInWithPassword({
				email: $('loginEmail').value.trim(),
				password: $('loginPassword').value
			});
			btn.disabled = false; btn.textContent = '登录';
			if (error) err.textContent = error.message;
		});
		$('registerForm').addEventListener('submit', async e => {
			e.preventDefault();
			const err = $('registerError'); err.textContent = '';
			const btn = e.target.querySelector('button[type=submit]');
			const email = $('registerEmail').value.trim();
			const password = $('registerPassword').value;
			const nickname = $('registerNickname').value.trim();
			const avatar = $('registerAvatar').value.trim();
			if (password.length < 6) { err.textContent = '密码至少6位'; return; }
			if (!nickname) { err.textContent = '请填写昵称'; return; }
			btn.disabled = true; btn.textContent = '注册中...';
			const { error } = await window.supabaseClient.auth.signUp({
				email, password,
				options: { data: { nickname, avatar_url: avatar || null } }
			});
			btn.disabled = false; btn.textContent = '注册';
			if (error) err.textContent = error.message;
			else err.textContent = '注册成功！若已开启邮箱验证请查收邮件';
		});
	}

	// ========== 事件绑定 ==========
	function bindEvents() {
		$('createGroupBtn').addEventListener('click', () => {
			$('createGroupError').textContent = '';
			$('createGroupModal').classList.add('show');
		});
		$('closeCreateGroupModal').addEventListener('click', () => $('createGroupModal').classList.remove('show'));
		$('confirmCreateGroup').addEventListener('click', createGroup);
		$('deleteGroupBtn').addEventListener('click', deleteGroup);

		$('sendBtn').addEventListener('click', sendMessage);
		$('messageInput').addEventListener('keydown', e => {
			if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
		});

		$('adminBtn').addEventListener('click', openAdmin);
		$('closeAdminModal').addEventListener('click', () => $('adminModal').classList.remove('show'));

		$('createGroupModal').addEventListener('click', e => {
			if (e.target === e.currentTarget) e.currentTarget.classList.remove('show');
		});
		$('adminModal').addEventListener('click', e => {
			if (e.target === e.currentTarget) e.currentTarget.classList.remove('show');
		});
	}

	// ========== 启动 ==========
	window.addEventListener('supabase-ready', () => {
		bindAuth();
		bindEvents();
		checkAuth();
	});
})();