// ============================================================
// AUTH / LOGIN
// ============================================================
var AUTH_PASSWORD = 'gyl2026'; // 默认密码，可自行修改
(function(){
  if (localStorage.getItem('scm_auth') === '1') {
    document.getElementById('loginOverlay').classList.add('hidden');
    document.getElementById('appContainer').style.display = '';
  }
})();
function doLogin(){
  var pwd = document.getElementById('loginPwd').value;
  if (pwd === AUTH_PASSWORD) {
    localStorage.setItem('scm_auth', '1');
    document.getElementById('loginOverlay').classList.add('hidden');
    document.getElementById('appContainer').style.display = '';
    document.getElementById('loginErr').textContent = '';
    // 登录成功后渲染页面内容
    showView(activeView || 'dashboard');
  } else {
    document.getElementById('loginErr').textContent = '密码错误，请重试';
    document.getElementById('loginPwd').value = '';
    document.getElementById('loginPwd').focus();
  }
}
document.getElementById('loginPwd').addEventListener('keydown', function(e){
  if (e.key === 'Enter') doLogin();
});
function lockApp(){
  localStorage.removeItem('scm_auth');
  document.getElementById('loginOverlay').classList.remove('hidden');
  document.getElementById('appContainer').style.display = 'none';
  document.getElementById('loginPwd').value = '';
  document.getElementById('loginErr').textContent = '';
}
