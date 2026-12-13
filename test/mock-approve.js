'use strict';
// Approve hook for the mock app.
module.exports = async function approve({ userIndex, qrResponse, config }) {
  const res = await fetch(new URL('/api/auth/v1/qr/approve', config.baseUrl), {
    method: 'POST',
    body: JSON.stringify({ qrId: qrResponse.body.qrId, userId: `user-${userIndex}` }),
  });
  if (!res.ok) throw new Error(`approve failed: HTTP ${res.status}`);
};
