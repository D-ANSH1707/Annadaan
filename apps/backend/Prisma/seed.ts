import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const places: Array<{ name: string; code: string; district: string; city: string }> = [
  { name: 'Andhra Pradesh', code: 'AP', district: 'NTR', city: 'Vijayawada' },
  { name: 'Arunachal Pradesh', code: 'AR', district: 'Papum Pare', city: 'Itanagar' },
  { name: 'Assam', code: 'AS', district: 'Kamrup Metropolitan', city: 'Guwahati' },
  { name: 'Bihar', code: 'BR', district: 'Patna', city: 'Patna' },
  { name: 'Chhattisgarh', code: 'CG', district: 'Raipur', city: 'Raipur' },
  { name: 'Goa', code: 'GA', district: 'North Goa', city: 'Panaji' },
  { name: 'Gujarat', code: 'GJ', district: 'Ahmedabad', city: 'Ahmedabad' },
  { name: 'Haryana', code: 'HR', district: 'Gurugram', city: 'Gurugram' },
  { name: 'Himachal Pradesh', code: 'HP', district: 'Shimla', city: 'Shimla' },
  { name: 'Jharkhand', code: 'JH', district: 'Ranchi', city: 'Ranchi' },
  { name: 'Karnataka', code: 'KA', district: 'Bengaluru Urban', city: 'Bengaluru' },
  { name: 'Kerala', code: 'KL', district: 'Ernakulam', city: 'Kochi' },
  { name: 'Madhya Pradesh', code: 'MP', district: 'Bhopal', city: 'Bhopal' },
  { name: 'Maharashtra', code: 'MH', district: 'Mumbai City', city: 'Mumbai' },
  { name: 'Manipur', code: 'MN', district: 'Imphal West', city: 'Imphal' },
  { name: 'Meghalaya', code: 'ML', district: 'East Khasi Hills', city: 'Shillong' },
  { name: 'Mizoram', code: 'MZ', district: 'Aizawl', city: 'Aizawl' },
  { name: 'Nagaland', code: 'NL', district: 'Kohima', city: 'Kohima' },
  { name: 'Odisha', code: 'OD', district: 'Khordha', city: 'Bhubaneswar' },
  { name: 'Punjab', code: 'PB', district: 'Ludhiana', city: 'Ludhiana' },
  { name: 'Rajasthan', code: 'RJ', district: 'Jaipur', city: 'Jaipur' },
  { name: 'Sikkim', code: 'SK', district: 'Gangtok', city: 'Gangtok' },
  { name: 'Tamil Nadu', code: 'TN', district: 'Chennai', city: 'Chennai' },
  { name: 'Telangana', code: 'TG', district: 'Hyderabad', city: 'Hyderabad' },
  { name: 'Tripura', code: 'TR', district: 'West Tripura', city: 'Agartala' },
  { name: 'Uttar Pradesh', code: 'UP', district: 'Lucknow', city: 'Lucknow' },
  { name: 'Uttarakhand', code: 'UT', district: 'Dehradun', city: 'Dehradun' },
  { name: 'West Bengal', code: 'WB', district: 'Kolkata', city: 'Kolkata' },
  { name: 'Andaman and Nicobar Islands', code: 'AN', district: 'South Andaman', city: 'Port Blair' },
  { name: 'Chandigarh', code: 'CH', district: 'Chandigarh', city: 'Chandigarh' },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', code: 'DH', district: 'Dadra and Nagar Haveli', city: 'Silvassa' },
  { name: 'Delhi', code: 'DL', district: 'New Delhi', city: 'New Delhi' },
  { name: 'Jammu and Kashmir', code: 'JK', district: 'Srinagar', city: 'Srinagar' },
  { name: 'Ladakh', code: 'LA', district: 'Leh', city: 'Leh' },
  { name: 'Lakshadweep', code: 'LD', district: 'Lakshadweep', city: 'Kavaratti' },
  { name: 'Puducherry', code: 'PY', district: 'Puducherry', city: 'Puducherry' },
];

async function main() {
  for (const place of places) {
    const state = await prisma.state.upsert({
      where: { code: place.code },
      update: { name: place.name },
      create: { code: place.code, name: place.name },
    });

    const district = await prisma.district.upsert({
      where: { name_stateId: { name: place.district, stateId: state.id } },
      update: {},
      create: { name: place.district, stateId: state.id },
    });

    await prisma.city.upsert({
      where: { name_districtId: { name: place.city, districtId: district.id } },
      update: {},
      create: { name: place.city, districtId: district.id },
    });
  }
  // Demo administrator (login: admin@annadaan.com / Admin as administrator)
  const demoAdminHash = await bcrypt.hash('Admin', 12);
  await prisma.user.upsert({
    where: { email: 'admin@annadaan.com' },
    update: {
      passwordHash: demoAdminHash,
      role: 'ADMIN',
      isActive: true,
      phone: '+919999000001',
      firstName: 'Annadaan',
      lastName: 'Administrator',
    },
    create: {
      email: 'admin@annadaan.com',
      phone: '+919999000001',
      passwordHash: demoAdminHash,
      firstName: 'Annadaan',
      lastName: 'Administrator',
      role: 'ADMIN',
    },
  });

  const adminEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const adminPhone = process.env.BOOTSTRAP_ADMIN_PHONE;
  if (adminEmail || adminPassword || adminPhone) {
    if (!adminEmail || !adminPassword || !adminPhone || adminPassword.length < 12) {
      throw new Error('Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD (12+ characters), and BOOTSTRAP_ADMIN_PHONE together.');
    }
    const passwordHash = await bcrypt.hash(adminPassword, 12);
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: { passwordHash, role: 'ADMIN', isActive: true, phone: adminPhone },
      create: {
        email: adminEmail,
        phone: adminPhone,
        passwordHash,
        firstName: process.env.BOOTSTRAP_ADMIN_FIRST_NAME ?? 'Annadaan',
        lastName: process.env.BOOTSTRAP_ADMIN_LAST_NAME ?? 'Admin',
        role: 'ADMIN',
      },
    });
  }
  console.log(`Seeded ${places.length} Indian states and union territories with a major city each.`);
  console.log('Demo admin ready: admin@annadaan.com (sign in as administrator).');
}

main()
  .catch((error: unknown) => {
    console.error('Database seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
