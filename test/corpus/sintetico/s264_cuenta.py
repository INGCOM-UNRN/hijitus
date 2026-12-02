saldo = 1000
movimientos = [("extraccion", 500), ("deposito", 1500), ("extraccion", 200), ("extraccion", 500), ("extraccion", 200)]
for tipo, monto in movimientos:
    if tipo == "deposito":
        saldo += monto
    elif monto > saldo:
        print("Fondos insuficientes para extraer", monto)
    else:
        saldo -= monto
print("Saldo final:", saldo)
