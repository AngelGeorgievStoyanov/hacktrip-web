import type { Metadata } from 'next';
import { NOINDEX } from '@/constants/seo';
import { AdminUserForm } from '@/components/admin';

interface AdminUserEditPageProps {
  params: Promise<{ userRef: string }>;
}

export const metadata: Metadata = {
  title: 'Edit user',
  robots: NOINDEX,
};

export default async function AdminUserEditPage({ params }: AdminUserEditPageProps) {
  const { userRef } = await params;
  return (
    <section>
      <AdminUserForm userRef={userRef} />
    </section>
  );
}
