import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { RequireAuth, RequireRoutePermission, RequireAnyRoutePermission } from './guards';
import { AuthContextProvider } from '@/auth/context';
import { createDevAuthProvider } from '@/auth/dev-provider';
import type { AuthProvider } from '@/auth/types';

function setup(authorities: string[], token: string | null, initial = '/secret') {
  const provider = createDevAuthProvider({ token, authorities, user: null });
  return render(
    <AuthContextProvider provider={provider}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/login" element={<div>login-page</div>} />
          <Route element={<RequireAuth />}>
            <Route
              path="/secret"
              element={
                <RequireRoutePermission code="READ_CUSTOMER">
                  <div>secret-content</div>
                </RequireRoutePermission>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContextProvider>,
  );
}

describe('route guards', () => {
  it('redirects to /login when unauthenticated', () => {
    setup([], null);
    expect(screen.getByText('login-page')).toBeInTheDocument();
  });
  it('shows not-permitted when authenticated but lacking permission', () => {
    setup([], 't');
    expect(screen.getByText(/not permitted/i)).toBeInTheDocument();
  });
  it('renders content when authorized', () => {
    setup(['READ_CUSTOMER'], 't');
    expect(screen.getByText('secret-content')).toBeInTheDocument();
  });

  it('shows a loading state until the provider is ready (no false /login redirect)', () => {
    const notReady: AuthProvider = {
      isAuthenticated: () => false,
      isReady: () => false,
      getUser: () => null,
      getAuthorities: () => [],
      getToken: async () => null,
      login: async () => {},
      completeRedirectLogin: async () => {},
      logout: async () => {},
    };
    render(
      <AuthContextProvider provider={notReady}>
        <MemoryRouter initialEntries={['/secret']}>
          <Routes>
            <Route path="/login" element={<div>login-page</div>} />
            <Route element={<RequireAuth />}>
              <Route path="/secret" element={<div>secret-content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContextProvider>,
    );
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
    expect(screen.queryByText('login-page')).not.toBeInTheDocument();
  });

  it('RequireAnyRoutePermission admits either code and 403s with neither', () => {
    const renderAt = (authorities: string[]) =>
      render(
        <AuthContextProvider provider={createDevAuthProvider({ token: 't', authorities, user: null })}>
          <MemoryRouter initialEntries={['/x']}>
            <Routes>
              <Route path="/x" element={
                <RequireAnyRoutePermission codes={['APPROVE_ACCOUNT', 'MANAGE_MAKER_CHECKER']}>
                  <div>any-content</div>
                </RequireAnyRoutePermission>
              } />
            </Routes>
          </MemoryRouter>
        </AuthContextProvider>,
      );
    const a = renderAt(['MANAGE_MAKER_CHECKER']);
    expect(a.getByText('any-content')).toBeInTheDocument();
    a.unmount();
    const b = renderAt(['READ_ACCOUNT']);
    expect(b.getByText(/not permitted/i)).toBeInTheDocument();
  });
});
