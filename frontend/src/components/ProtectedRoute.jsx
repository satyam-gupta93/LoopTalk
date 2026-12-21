import { useContext } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AuthContext } from "../contexts/AuthContext";
import SessionLoader from "./SessionLoader";

export default function ProtectedRoute({ children }) {
    const location = useLocation();
    const { isLoading, isAuthenticated } = useContext(AuthContext);

    // Nothing private renders until the session check has finished.
    if (isLoading) {
        return <SessionLoader />;
    }

    if (!isAuthenticated) {
        const next = `${location.pathname}${location.search}${location.hash}`;
        return <Navigate to={`/auth?next=${encodeURIComponent(next)}`} replace />;
    }

    return children;
}
