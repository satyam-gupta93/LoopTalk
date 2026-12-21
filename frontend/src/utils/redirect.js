// Only same-app paths are allowed, so a crafted ?next= link can't send
// users to another site after they sign in.
export const getSafeRedirect = (target) => {
    if (typeof target === "string" && target.startsWith("/") && !target.startsWith("//") && !target.startsWith("/auth")) {
        return target;
    }
    return "/home";
};
