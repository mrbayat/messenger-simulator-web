'use strict';
// Approve hook: plays the primary (Android) device for one simulated user.
//
// Copy this file to hooks/approve-qr.js and implement it with your existing
// mobile-login simulation. It is called once per user during provisioning,
// right after the web client requested a QR login.
//
//   userIndex   number of the simulated user (USER_START .. USER_START+USER_COUNT-1);
//               map it to a test account, e.g. a phone number
//   qrResponse  { url, status, body } of the web client's QR request
//               (POST /api/auth/v1/qr/request); body is parsed JSON when possible
//   page        the Playwright page, if you need to read something from the DOM
//   config      the simulator config
//
// What it has to do, in whatever way your backend expects:
//   1. log the test account in as a mobile device (OTP send/verify)
//   2. make sure the account has its identity and prekeys uploaded
//   3. approve the QR login (POST /api/auth/v1/qr/approve), including any key
//      material the web client expects from the primary device
// Resolve when the approval was accepted; throw to fail this user.
module.exports = async function approve({ userIndex, qrResponse, page, config }) {
  throw new Error('hooks/approve-qr.js is not implemented yet');
};
