import { useContext, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { AuthContext } from "../contexts/AuthContext";
import SessionLoader from "../components/SessionLoader";

const withAuth = (WrappedComponent) => {
    const AuthComponent = (props) => {
        const router = useNavigate();
        const location = useLocation();
        const { isLoading, isAuthenticated } = useContext(AuthContext);

        useEffect(() => {
            if (!isLoading && !isAuthenticated) {
                const next = `${location.pathname}${location.search}`;
                router(`/auth?next=${encodeURIComponent(next)}`, { replace: true });
            }
        }, [isLoading, isAuthenticated, location.pathname, location.search, router]);

        // Nothing private renders until the session check has finished.
        if (isLoading || !isAuthenticated) {
            return <SessionLoader />;
        }

        return <WrappedComponent {...props} />;
    };

    return AuthComponent;
};

export default withAuth;
