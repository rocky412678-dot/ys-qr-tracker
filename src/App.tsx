import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { CustomerPage } from './pages/CustomerPage'
import { InternalPage } from './pages/InternalPage'
import { NewOrderPage } from './pages/NewOrderPage'
import { PrintPage } from './pages/PrintPage'
import { ShopDispatchPage } from './pages/ShopDispatchPage'
import { TvcPage } from './pages/TvcPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<NewOrderPage />} />
        <Route path="/new" element={<NewOrderPage />} />
        <Route path="/shop" element={<ShopDispatchPage />} />
        <Route path="/tvc" element={<TvcPage />} />
        <Route path="/internal" element={<InternalPage />} />
        <Route path="/customer" element={<CustomerPage />} />
        <Route path="/print" element={<PrintPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
