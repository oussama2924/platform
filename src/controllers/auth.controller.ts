import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import prisma from '../config/database';
import { logAudit } from '../utils/article-helpers';

// Login endpoint
export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    // Find user
    const user = await prisma.aps2024_users.findUnique({
      where: { email },
      include: {
        current_role: true,
        user_topic_assignment: true,
      },
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Check if user is active
    if (user.state !== 1) {
      return res.status(403).json({ error: 'Account is not active' });
    }

    // Verify password
    const passwordMatch = await bcrypt.compare(password, user.password);

    if (!passwordMatch) {
      // Increment login attempts
      await prisma.aps2024_users.update({
        where: { id_user: user.id_user },
        data: { login_attempts: user.login_attempts + 1 },
      });

      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Reset login attempts and update last visit
    await prisma.aps2024_users.update({
      where: { id_user: user.id_user },
      data: {
        login_attempts: 0,
        lastvisit_date: new Date(),
      },
    });

    // Create session
    req.session.userId = user.id_user;
    req.session.roleId = user.current_role_id;
    req.session.roleName = user.current_role.name;
    req.session.topicId = user.user_topic_assignment?.id_topic;

    // Create session record
    await prisma.aps2024_sessions.create({
      data: {
        id_user: user.id_user,
        adresse_ip: req.ip || 'unknown',
        is_active: true,
      },
    });

    // Log login
    await logAudit(user.id_user, 'LOGIN', 'user', user.id_user.toString(), null, req.ip);

    res.json({
      message: 'Login successful',
      user: {
        id: user.id_user,
        username: user.username,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.current_role.name,
        topicId: user.user_topic_assignment?.id_topic,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
};

// Logout endpoint
export const logout = async (req: Request, res: Response) => {
  try {
    const userId = req.session.userId;

    if (userId) {
      // Update session records
      await prisma.aps2024_sessions.updateMany({
        where: {
          id_user: userId,
          is_active: true,
        },
        data: {
          is_active: false,
          logout_date: new Date(),
        },
      });

      // Log logout
      await logAudit(userId, 'LOGOUT', 'user', userId.toString(), null, req.ip);
    }

    // Destroy session
    req.session.destroy((err) => {
      if (err) {
        console.error('Session destruction error:', err);
      }
    });

    res.json({ message: 'Logout successful' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ error: 'Logout failed' });
  }
};

// Get current user info
export const me = async (req: Request, res: Response) => {
  try {
    const userId = req.session.userId;

    if (!userId) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: {
        current_role: true,
        user_topic_assignment: {
          include: {
            aps2024_topics: true,
          },
        },
      },
      select: {
        id_user: true,
        username: true,
        email: true,
        first_name: true,
        last_name: true,
        post: true,
        state: true,
        lastvisit_date: true,
        current_role: {
          select: {
            id_role: true,
            name: true,
            description: true,
          },
        },
        user_topic_assignment: {
          select: {
            id_topic: true,
            aps2024_topics: {
              select: {
                id_topic: true,
                name: true,
                description: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Failed to get user info' });
  }
};
