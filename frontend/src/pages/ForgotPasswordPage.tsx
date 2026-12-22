import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ForgotPasswordFlow } from '../components/ForgotPasswordFlow';
import { useAuth } from '../context/AuthContext';
import {
  requestPasswordReset,
  submitPasswordReset,
  verifyPasswordResetOtp,
} from '../services/apiClient';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const { logout } = useAuth();

  const handleGoToLogin = useCallback(() => {
    navigate('/login');
  }, [navigate]);

  return (
    <div className="mx-auto flex min-h-[76vh] max-w-md items-center px-4 py-12">
      <div className="glow-card w-full rounded-2xl border border-emerald-500/25 bg-[#08120e] p-8">
        <ForgotPasswordFlow
          onRequestOtp={requestPasswordReset}
          onVerifyOtp={verifyPasswordResetOtp}
          onResetPassword={submitPasswordReset}
          onPasswordUpdated={logout}
          onNavigateToLogin={handleGoToLogin}
          loginLinkLabel="Back to login"
        />
      </div>
    </div>
  );
};
