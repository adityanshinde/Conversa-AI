import { Routes } from '@angular/router';
import { AgentWorkspace } from './components/agent-workspace';
import { CustomerView } from './components/customer-view';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'agent/refund-r104',
  },
  {
    path: 'agent/:id',
    component: AgentWorkspace,
    title: 'Conversa AI · Agent workspace',
  },
  {
    path: 'customer/:id',
    component: CustomerView,
    title: 'Conversa AI · Customer view',
  },
  {
    path: '**',
    redirectTo: 'agent/refund-r104',
  },
];
