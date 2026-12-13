import type { RouteObject } from 'react-router';
import { GuestOnly, RequireAdmin, RequireAuth, RequireCustomer } from './auth/guards';
import { AppLayout } from './components/layout/AppLayout';
import { Root } from './components/layout/Root';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminCreateEventPage, AdminEditEventPage } from './pages/admin/AdminEventFormPage';
import { AnalyticsPage } from './pages/admin/AnalyticsPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { MyBookingsPage } from './pages/bookings/MyBookingsPage';
import { EventDetailsPage } from './pages/events/EventDetailsPage';
import { EventsPage } from './pages/events/EventsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { MyWaitlistPage } from './pages/waitlist/MyWaitlistPage';

/** Route table, shared by the browser router (main.tsx) and tests (memory router). */
export const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      {
        path: '/',
        element: <AppLayout />,
        children: [
          {
            element: <GuestOnly />,
            children: [
              { path: 'login', element: <LoginPage /> },
              { path: 'register', element: <RegisterPage /> },
            ],
          },
          {
            element: <RequireAuth />,
            children: [
              { index: true, element: <EventsPage /> },
              { path: 'events/:id', element: <EventDetailsPage /> },
              {
                // Customers only: admins cannot book, so the UI offers them no waitlist either.
                element: <RequireCustomer />,
                children: [
                  { path: 'bookings', element: <MyBookingsPage /> },
                  { path: 'waitlist', element: <MyWaitlistPage /> },
                ],
              },
              {
                path: 'admin',
                element: <RequireAdmin />,
                children: [
                  { index: true, element: <AdminDashboardPage /> },
                  { path: 'events/new', element: <AdminCreateEventPage /> },
                  { path: 'events/:id/edit', element: <AdminEditEventPage /> },
                ],
              },
              {
                path: 'analytics',
                element: <RequireAdmin />,
                children: [{ index: true, element: <AnalyticsPage /> }],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
];
