// Asks for access to one site. The browser only lets an extension ask from a click on its own page.
import { requestAccess } from './reader.js';

const site = new URLSearchParams(location.search).get('site');
document.getElementById('site').textContent = site;
document.getElementById('no').addEventListener('click', () => window.close());
document.getElementById('yes').addEventListener('click', async () => {
  try { await requestAccess(site); } finally { window.close(); }
});
document.getElementById('yes').focus();
