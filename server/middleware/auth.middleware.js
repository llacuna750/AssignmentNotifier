import jwt from "jsonwebtoken";
import UserRepository from "../modules/users/user.repository.js";

// ? someone is making a request get user details --> authorize middle --> verify --> if valid --> next --> get User details

const authorize = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;
    const bearerToken = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined;

    // Prefer the existing Bearer header when supplied; otherwise use the login cookie.
    const token = bearerToken || req.cookies?.accessToken;

    if (!token)
      return res.status(401).json({
        success: false,
        message: `User hasn't logged in. / Unauthorized 🙁`,
      });

    const decoded = jwt.verify(token, process.env.JWT_SECRET); // ? return sample { userId: 85, iat: 1795146369, exp: 1795232769 }
    
    const user = await UserRepository.findById(decoded.userId);

    if (!user)
      return res.status(401).json({
        success: false,
        message: `User hasn't logged in. / Unauthorized 🙁`,
      });

    req.user = user;

    next();
  } catch (error) {
    // Expired or malformed JWTs are authentication failures, not server errors.
    const isInvalidToken = [
      "TokenExpiredError",
      "JsonWebTokenError",
      "NotBeforeError",
    ].includes(error.name);

    if (isInvalidToken) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is invalid or expired.",
      });
    }

    next(error);
  }
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!allowedRoles.includes(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: `${allowedRoles.map((role) => role[0].toUpperCase() + role.slice(1)).join(" or ")} access required.`,
    });
  }

  next();
};

const requireAdmin = requireRole("admin");
const requireStaff = requireRole("admin", "staff");

export { requireAdmin, requireStaff, requireRole };
export default authorize;
