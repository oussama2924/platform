import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting database seed...');

  // Create privileges
  console.log('Creating privileges...');
  const privileges = await Promise.all([
    prisma.aps2024_privileges.upsert({
      where: { name: 'CREATE_ARTICLE' },
      update: {},
      create: { name: 'CREATE_ARTICLE', description: 'Can create articles' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'EDIT_ARTICLE' },
      update: {},
      create: { name: 'EDIT_ARTICLE', description: 'Can edit articles' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'DELETE_ARTICLE' },
      update: {},
      create: { name: 'DELETE_ARTICLE', description: 'Can delete articles' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'REVIEW_ARTICLE' },
      update: {},
      create: { name: 'REVIEW_ARTICLE', description: 'Can review articles' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'BROADCAST_ARTICLE' },
      update: {},
      create: { name: 'BROADCAST_ARTICLE', description: 'Can broadcast articles' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'MANAGE_USERS' },
      update: {},
      create: { name: 'MANAGE_USERS', description: 'Can manage users' },
    }),
    prisma.aps2024_privileges.upsert({
      where: { name: 'VIEW_AUDIT_LOGS' },
      update: {},
      create: { name: 'VIEW_AUDIT_LOGS', description: 'Can view audit logs' },
    }),
  ]);

  console.log(`✓ Created ${privileges.length} privileges`);

  // Create roles
  console.log('Creating roles...');
  const roleRedacteur = await prisma.aps2024_roles.upsert({
    where: { name: 'Redacteur' },
    update: {},
    create: {
      name: 'Redacteur',
      description: 'Article writer - can create and edit own articles',
      created_by: 'system',
      unchangeable: true,
    },
  });

  const roleRedacteurChef = await prisma.aps2024_roles.upsert({
    where: { name: 'Redacteur-Chef' },
    update: {},
    create: {
      name: 'Redacteur-Chef',
      description: 'Chief editor - reviews and validates articles from redacteurs',
      created_by: 'system',
      unchangeable: true,
    },
  });

  const roleCVC = await prisma.aps2024_roles.upsert({
    where: { name: 'CVC' },
    update: {},
    create: {
      name: 'CVC',
      description: 'Central validator - final review and broadcast',
      created_by: 'system',
      unchangeable: true,
    },
  });

  const roleSuperviseur = await prisma.aps2024_roles.upsert({
    where: { name: 'Superviseur' },
    update: {},
    create: {
      name: 'Superviseur',
      description: 'Supervisor - read-only access to audit logs',
      created_by: 'system',
      unchangeable: true,
    },
  });

  const roleAdmin = await prisma.aps2024_roles.upsert({
    where: { name: 'Admin' },
    update: {},
    create: {
      name: 'Admin',
      description: 'System administrator - full access',
      created_by: 'system',
      unchangeable: true,
    },
  });

  console.log('✓ Created 5 roles');

  // Assign privileges to roles
  console.log('Assigning privileges to roles...');
  
  // Redacteur privileges
  await prisma.aps2024_roles_privileges.createMany({
    data: [
      { id_role: roleRedacteur.id_role, id_privileges: privileges[0].id_privileges },
      { id_role: roleRedacteur.id_role, id_privileges: privileges[1].id_privileges },
    ],
    skipDuplicates: true,
  });

  // Redacteur-Chef privileges
  await prisma.aps2024_roles_privileges.createMany({
    data: [
      { id_role: roleRedacteurChef.id_role, id_privileges: privileges[0].id_privileges },
      { id_role: roleRedacteurChef.id_role, id_privileges: privileges[1].id_privileges },
      { id_role: roleRedacteurChef.id_role, id_privileges: privileges[3].id_privileges },
    ],
    skipDuplicates: true,
  });

  // CVC privileges
  await prisma.aps2024_roles_privileges.createMany({
    data: privileges.slice(0, 5).map(p => ({
      id_role: roleCVC.id_role,
      id_privileges: p.id_privileges,
    })),
    skipDuplicates: true,
  });

  // Superviseur privileges
  await prisma.aps2024_roles_privileges.createMany({
    data: [
      { id_role: roleSuperviseur.id_role, id_privileges: privileges[6].id_privileges },
    ],
    skipDuplicates: true,
  });

  // Admin privileges (all)
  await prisma.aps2024_roles_privileges.createMany({
    data: privileges.map(p => ({
      id_role: roleAdmin.id_role,
      id_privileges: p.id_privileges,
    })),
    skipDuplicates: true,
  });

  console.log('✓ Assigned privileges to roles');

  // Create topics
  console.log('Creating topics...');
  const topics = await Promise.all([
    prisma.aps2024_topics.upsert({
      where: { name: 'Politics' },
      update: {},
      create: { name: 'Politics', description: 'Political news and analysis' },
    }),
    prisma.aps2024_topics.upsert({
      where: { name: 'Economy' },
      update: {},
      create: { name: 'Economy', description: 'Economic news and business' },
    }),
    prisma.aps2024_topics.upsert({
      where: { name: 'Sports' },
      update: {},
      create: { name: 'Sports', description: 'Sports coverage' },
    }),
    prisma.aps2024_topics.upsert({
      where: { name: 'Culture' },
      update: {},
      create: { name: 'Culture', description: 'Arts and culture' },
    }),
  ]);

  console.log(`✓ Created ${topics.length} topics`);

  // Create categories
  console.log('Creating categories...');
  const categories = await Promise.all([
    prisma.aps2024_categories.upsert({
      where: { name: 'Breaking News' },
      update: {},
      create: { name: 'Breaking News', description: 'Urgent news' },
    }),
    prisma.aps2024_categories.upsert({
      where: { name: 'Investigation' },
      update: {},
      create: { name: 'Investigation', description: 'Investigative journalism' },
    }),
    prisma.aps2024_categories.upsert({
      where: { name: 'Opinion' },
      update: {},
      create: { name: 'Opinion', description: 'Opinion pieces' },
    }),
    prisma.aps2024_categories.upsert({
      where: { name: 'Analysis' },
      update: {},
      create: { name: 'Analysis', description: 'In-depth analysis' },
    }),
  ]);

  console.log(`✓ Created ${categories.length} categories`);

  // Create sample users
  console.log('Creating sample users...');
  const hashedPassword = await bcrypt.hash('password123', 10);

  const adminUser = await prisma.aps2024_users.upsert({
    where: { email: 'admin@aps.dz' },
    update: {},
    create: {
      username: 'admin',
      email: 'admin@aps.dz',
      password: hashedPassword,
      first_name: 'System',
      last_name: 'Administrator',
      current_role_id: roleAdmin.id_role,
      register_by: 'system',
      state: 1,
    },
  });

  const cvcUser = await prisma.aps2024_users.upsert({
    where: { email: 'cvc@aps.dz' },
    update: {},
    create: {
      username: 'cvc_user',
      email: 'cvc@aps.dz',
      password: hashedPassword,
      first_name: 'CVC',
      last_name: 'Validator',
      current_role_id: roleCVC.id_role,
      register_by: 'system',
      state: 1,
    },
  });

  const rcUser = await prisma.aps2024_users.upsert({
    where: { email: 'rc.politics@aps.dz' },
    update: {},
    create: {
      username: 'rc_politics',
      email: 'rc.politics@aps.dz',
      password: hashedPassword,
      first_name: 'John',
      last_name: 'Chief',
      current_role_id: roleRedacteurChef.id_role,
      register_by: 'system',
      state: 1,
    },
  });

  const redacteurUser = await prisma.aps2024_users.upsert({
    where: { email: 'redacteur.politics@aps.dz' },
    update: {},
    create: {
      username: 'redacteur_politics',
      email: 'redacteur.politics@aps.dz',
      password: hashedPassword,
      first_name: 'Jane',
      last_name: 'Writer',
      current_role_id: roleRedacteur.id_role,
      register_by: 'system',
      state: 1,
    },
  });

  console.log('✓ Created sample users');

  // Assign topics to users
  console.log('Assigning topics to users...');
  await prisma.aps2024_user_topic_assignment.upsert({
    where: { id_user: rcUser.id_user },
    update: {},
    create: {
      id_user: rcUser.id_user,
      id_topic: topics[0].id_topic, // Politics
      assigned_by: adminUser.id_user,
    },
  });

  await prisma.aps2024_user_topic_assignment.upsert({
    where: { id_user: redacteurUser.id_user },
    update: {},
    create: {
      id_user: redacteurUser.id_user,
      id_topic: topics[0].id_topic, // Politics
      assigned_by: adminUser.id_user,
    },
  });

  console.log('✓ Assigned topics to users');

  console.log('\n✅ Seed completed successfully!\n');
  console.log('Sample credentials:');
  console.log('  Admin:     admin@aps.dz / password123');
  console.log('  CVC:       cvc@aps.dz / password123');
  console.log('  RC:        rc.politics@aps.dz / password123');
  console.log('  Redacteur: redacteur.politics@aps.dz / password123');
}

main()
  .catch((e) => {
    console.error('Error during seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
