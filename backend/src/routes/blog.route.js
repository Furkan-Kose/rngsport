import express from "express";
import {
  listPosts,
  getPost,
  serveBlogImage,
  listPostsAdmin,
  getPostAdmin,
  createPost,
  updatePost,
  deletePost,
  reorderPosts,
  presignBlogImage,
} from "../controllers/blog.controller.js";
import { authMiddleware, requireAdmin } from "../middleware/authMiddleware.js";

const router = express.Router();
const admin = [authMiddleware, requireAdmin];

// Panel ve görsel rotaları /:slug'dan ÖNCE ("admin" ve "image" yazı adresi olamaz)
router.get("/admin/posts", ...admin, listPostsAdmin);
router.post("/admin/posts", ...admin, createPost);
router.post("/admin/posts/reorder", ...admin, reorderPosts);
router.get("/admin/posts/:id", ...admin, getPostAdmin);
router.put("/admin/posts/:id", ...admin, updatePost);
router.delete("/admin/posts/:id", ...admin, deletePost);
router.post("/admin/posts/:id/upload-image", ...admin, presignBlogImage);
router.get("/image/:folder/:file", serveBlogImage); // Public: sabit görsel adresi (cache'lenir)

// Public
router.get("/", listPosts);
router.get("/:slug", getPost);

export default router;
