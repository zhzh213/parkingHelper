import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { Layout } from './components/Layout';
import { AuthGate } from './components/AuthGate';
import { Home } from './views/Home';
import { NearbyDistricts } from './views/NearbyDistricts';
import { DistrictList } from './views/DistrictList';
import { DistrictEdit } from './views/DistrictEdit';
import { History } from './views/History';
import { Settings } from './views/Settings';
import { Auth } from './views/Auth';

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Home />} />
            <Route
              path="nearby"
              element={
                <AuthGate>
                  <NearbyDistricts />
                </AuthGate>
              }
            />
            <Route path="districts" element={<DistrictList />} />
            <Route path="districts/:id" element={<DistrictEdit />} />
            <Route path="history" element={<History />} />
            <Route path="settings" element={<Settings />} />
            <Route path="auth" element={<Auth />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </AppProvider>
  );
}
