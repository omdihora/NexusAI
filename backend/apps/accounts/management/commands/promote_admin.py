from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from apps.accounts.models import UserProfile


class Command(BaseCommand):
    help = 'Promote an existing registered user to Nexus AI Administrator or Super Administrator (CLI-only).'

    def add_arguments(self, parser):
        parser.add_argument('email', type=str, help='Email address of the existing user account')
        parser.add_argument(
            '--role',
            type=str,
            default='superadmin',
            choices=['moderator', 'admin', 'superadmin', 'user'],
            help='RBAC role to assign (default: superadmin)',
        )

    def handle(self, *args, **options):
        email = options['email'].strip().lower()
        role = options['role']
        user = User.objects.filter(username=email).first() or User.objects.filter(email=email).first()
        if not user:
            raise CommandError(f'No user found with email "{email}". Register the account first.')

        prof, _ = UserProfile.objects.get_or_create(user=user)
        prof.role = role
        prof.account_status = 'active'
        prof.save(update_fields=['role', 'account_status'])

        user.is_staff = role in ('moderator', 'admin', 'superadmin')
        user.is_superuser = role == 'superadmin'
        user.is_active = True
        user.save(update_fields=['is_staff', 'is_superuser', 'is_active'])

        self.stdout.write(
            self.style.SUCCESS(
                f'Updated {user.email}: role={role}, is_staff={user.is_staff}, is_superuser={user.is_superuser}'
            )
        )
