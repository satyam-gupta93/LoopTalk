import ProtectedRoute from "../components/ProtectedRoute";

// eslint-disable-next-line no-unused-vars
const withAuth = (WrappedComponent) => {
    const AuthComponent = (props) => (
        <ProtectedRoute>
            <WrappedComponent {...props} />
        </ProtectedRoute>
    );

    return AuthComponent;
};

export default withAuth;
