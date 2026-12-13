import { BrowserAuthError, InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser';
import { config } from './config.js';

let msal;

/** Initializes MSAL, completes a pending redirect and returns the signed-in account (or null). */
export async function initAuth() {
  msal = new PublicClientApplication({
    auth: {
      clientId: config.clientId,
      authority: `https://login.microsoftonline.com/${config.tenantId}`,
      redirectUri: `${window.location.origin}/`,
      postLogoutRedirectUri: `${window.location.origin}/`,
    },
    cache: {
      cacheLocation: 'sessionStorage',
    },
  });

  await msal.initialize();
  const result = await msal.handleRedirectPromise();
  if (result?.account) {
    msal.setActiveAccount(result.account);
  } else if (!msal.getActiveAccount()) {
    const [account] = msal.getAllAccounts();
    if (account) msal.setActiveAccount(account);
  }
  return msal.getActiveAccount();
}

export function signIn() {
  // Ask for the API scope up front so the first API call needs no extra round trip.
  return msal.loginRedirect({ scopes: [config.apiScope] });
}

export function signOut() {
  return msal.logoutRedirect({ account: msal.getActiveAccount() });
}

/** Access token for the gallery API; falls back to a redirect when interaction is needed. */
export async function getAccessToken() {
  const account = msal.getActiveAccount();
  if (!account) throw new Error('Oturum açılmamış');

  const request = { scopes: [config.apiScope], account };
  try {
    const result = await msal.acquireTokenSilent(request);
    return result.accessToken;
  } catch (err) {
    if (err instanceof InteractionRequiredAuthError || err instanceof BrowserAuthError) {
      await msal.acquireTokenRedirect(request);
    }
    throw err;
  }
}
