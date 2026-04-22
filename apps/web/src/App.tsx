import { Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { Dashboard } from './routes/Dashboard';
import { VideoDetail } from './routes/VideoDetail';
import { SearchPage } from './routes/Search';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="videos/:id" element={<VideoDetail />} />
        <Route path="search" element={<SearchPage />} />
      </Route>
    </Routes>
  );
}
